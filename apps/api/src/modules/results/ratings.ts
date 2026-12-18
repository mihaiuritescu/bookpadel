import { and, asc, desc, eq, gt, inArray, isNotNull, lt, ne, or } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { transactionWithRetry, type Db, type Transaction } from '../../db/client.ts';
import { bookings, locks, matchResultPlayers, matchResults, playerProfiles } from '../../db/schema.ts';
import { guessLevel, rate, type PlayerState } from './rating.ts';

/** Where a result stands among all of them: when its match ended, then when it was entered. */
interface Place {
  endsAt: Date;
  id: string;
}

const MOST_ROUNDS = 5;

/**
 * Works out levels from the confirmed competitive results, in the order the matches were played.
 * Every level is a function of those results and of what each player declared, so a result that is
 * corrected, or confirmed late, is worked in by playing everything from its match on again. What
 * each match did to each player is kept with the result, and a player's level is that of their
 * last match.
 */
export class Ratings {
  private isRunning = false;
  /** Asked for while a run was going: it may have missed what was marked meanwhile. */
  private isAskedAgain = false;

  constructor(
    private readonly db: Db,
    private readonly log: FastifyBaseLogger,
  ) {}

  /** Works in every result that was marked. Safe to call at any time and from several servers. */
  async run(): Promise<void> {
    if (this.isRunning) {
      this.isAskedAgain = true;
      return;
    }
    this.isRunning = true;
    try {
      do {
        this.isAskedAgain = false;
        await this.markCancelled();
        for (let round = 0; round < MOST_ROUNDS; round++) {
          if (!(await this.workInEarliest())) break;
        }
      } while (this.isAskedAgain);
    } catch (error) {
      this.log.error({ err: error }, 'Could not work results into levels');
    } finally {
      this.isRunning = false;
    }
  }

  /**
   * A match that was cancelled after its result counted no longer counts: its result is marked, so
   * that its effect is taken out. Nothing needs to tell this part when a booking is cancelled.
   */
  private async markCancelled(): Promise<void> {
    const stale = await this.db
      .selectDistinct({ id: matchResults.id })
      .from(matchResultPlayers)
      .innerJoin(matchResults, eq(matchResults.id, matchResultPlayers.resultId))
      .innerJoin(bookings, eq(bookings.id, matchResults.bookingId))
      .where(and(isNotNull(matchResultPlayers.levelAfter), ne(bookings.status, 'confirmed'), eq(matchResults.ratingPending, false)));
    if (stale.length === 0) return;
    await this.db
      .update(matchResults)
      .set({ ratingPending: true })
      .where(inArray(matchResults.id, stale.map(({ id }) => id)));
  }

  /** Returns whether there was something to do. */
  private async workInEarliest(): Promise<boolean> {
    const [first] = await this.db
      .select({ id: matchResults.id, endsAt: bookings.endsAt })
      .from(matchResults)
      .innerJoin(bookings, eq(bookings.id, matchResults.bookingId))
      .where(eq(matchResults.ratingPending, true))
      .orderBy(asc(bookings.endsAt), asc(matchResults.id))
      .limit(1);
    if (!first) return false;
    await transactionWithRetry(this.db, (tx) => this.playAgainFrom(tx, first));
    return true;
  }

  private async playAgainFrom(tx: Transaction, from: Place): Promise<void> {
    // One at a time: what a level is depends on every match before it.
    await tx.select().from(locks).where(eq(locks.name, 'ratings')).for('update');

    const isFromHere = or(gt(bookings.endsAt, from.endsAt), and(eq(bookings.endsAt, from.endsAt), gtOrEqual(matchResults.id, from.id)));
    const order = await tx
      .select({ id: matchResults.id, bookingStatus: bookings.status })
      .from(matchResults)
      .innerJoin(bookings, eq(bookings.id, matchResults.bookingId))
      .where(isFromHere)
      .orderBy(asc(bookings.endsAt), asc(matchResults.id));
    if (order.length === 0) return;
    // Only the results are locked, never the bookings (others lock a booking, then its result), and
    // read again once locked: one that is confirmed meanwhile waits, and is marked for the next round.
    const locked = new Map(
      (
        await tx
          .select()
          .from(matchResults)
          .where(inArray(matchResults.id, order.map(({ id }) => id)))
          .for('update')
      ).map((result) => [result.id, result]),
    );
    const results = order.flatMap(({ id, bookingStatus }) => (locked.has(id) ? [{ result: locked.get(id)!, bookingStatus }] : []));
    const rows = await tx
      .select()
      .from(matchResultPlayers)
      .where(
        inArray(
          matchResultPlayers.resultId,
          results.map(({ result }) => result.id),
        ),
      );
    const people = [...new Set(rows.flatMap((row) => row.userId ?? []))];
    const profiles = new Map(
      (await tx.select().from(playerProfiles).where(inArray(playerProfiles.userId, [...people, '']))).map((profile) => [profile.userId, profile]),
    );

    // Everyone starts where their last match before this point left them, or where they declared.
    const states = new Map<string, PlayerState>();
    for (const userId of people) {
      const [latest] = await tx
        .select({ level: matchResultPlayers.levelAfter, reliability: matchResultPlayers.reliabilityAfter })
        .from(matchResultPlayers)
        .innerJoin(matchResults, eq(matchResults.id, matchResultPlayers.resultId))
        .innerJoin(bookings, eq(bookings.id, matchResults.bookingId))
        .where(
          and(
            eq(matchResultPlayers.userId, userId),
            isNotNull(matchResultPlayers.levelAfter),
            or(lt(bookings.endsAt, from.endsAt), and(eq(bookings.endsAt, from.endsAt), lt(matchResults.id, from.id))),
          ),
        )
        .orderBy(desc(bookings.endsAt), desc(matchResults.id))
        .limit(1);
      if (latest?.level != null) {
        states.set(userId, { level: latest.level, reliability: latest.reliability ?? 0 });
        continue;
      }
      const declared = profiles.get(userId)?.startLevel;
      if (declared != null) states.set(userId, { level: declared, reliability: 0 });
      // Who declared nothing, and whose profile is gone, is told apart below: from a level kept with the match.
    }

    for (const { result, bookingStatus } of results) {
      const mine = rows.filter((row) => row.resultId === result.id && row.userId !== null);
      const isRated = result.status === 'confirmed' && bookingStatus === 'confirmed' && result.isCompetitive && mine.length > 0;
      if (!isRated) {
        const stale = mine.filter((row) => row.levelAfter !== null);
        if (stale.length > 0) {
          await tx
            .update(matchResultPlayers)
            .set({ levelBefore: null, levelAfter: null, reliabilityBefore: null, reliabilityAfter: null })
            .where(inArray(matchResultPlayers.id, stale.map((row) => row.id)));
        }
        continue;
      }
      // Whoever has no level yet starts at that of the others in this match.
      for (const row of mine) {
        if (states.has(row.userId!)) continue;
        // Only someone whose profile is gone keeps what they had: for anyone else it would hold
        // the effect of matches that may have been taken out since.
        const kept = profiles.has(row.userId!) ? null : row.levelBefore;
        const others = mine.flatMap((other) => (other !== row ? (states.get(other.userId!)?.level ?? []) : []));
        states.set(row.userId!, { level: kept ?? guessLevel(others), reliability: row.reliabilityBefore ?? 0 });
      }
      const side = (team: 'a' | 'b') => mine.filter((row) => row.team === team).map((row) => row.userId!);
      const rated = rate(states, { teamA: side('a'), teamB: side('b'), winner: result.winner, sets: result.sets });
      for (const row of mine) {
        const { before, after } = rated.get(row.userId!)!;
        states.set(row.userId!, after);
        await tx
          .update(matchResultPlayers)
          .set({ levelBefore: before.level, levelAfter: after.level, reliabilityBefore: before.reliability, reliabilityAfter: after.reliability })
          .where(eq(matchResultPlayers.id, row.id));
      }
    }

    // A player's level is where their last match left it; with none left, what they declared.
    for (const userId of people) {
      const profile = profiles.get(userId);
      if (!profile) continue;
      const state = states.get(userId);
      const wasRated = rows.some((row) => row.userId === userId && row.levelAfter !== null);
      const level = state?.level ?? (wasRated ? (profile.startLevel ?? null) : profile.level);
      await tx
        .update(playerProfiles)
        .set({ level, levelReliability: state?.reliability ?? 0 })
        .where(eq(playerProfiles.userId, userId));
    }
    await tx
      .update(matchResults)
      .set({ ratingPending: false })
      .where(inArray(matchResults.id, results.map(({ result }) => result.id)));
  }
}

const gtOrEqual = (column: typeof matchResults.id, value: string) => or(gt(column, value), eq(column, value));
