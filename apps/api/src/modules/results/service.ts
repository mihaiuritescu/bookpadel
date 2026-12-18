import {
  checkScore,
  matchCapacity,
  RESULT_AUTO_CONFIRM_HOURS,
  RESULT_CHANGE_ANSWER_DAYS,
  RESULT_CHANGE_DAYS,
  type NotificationType,
  type ResultChangeRecord,
  type ResultInput,
  type ResultTeam,
  type ScoreCheck,
  type ScoreInput,
} from '@bookpadel/shared';
import { and, eq, lte } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { transactionWithRetry, type Db } from '../../db/client.ts';
import { bookingPlayers, bookings, clubs, courts, matchResultPlayers, matchResults } from '../../db/schema.ts';
import { AppError, notFound } from '../../errors.ts';
import type { BackgroundTasks } from '../../lib/background.ts';
import type { Realtime } from '../../lib/realtime.ts';
import type { UserRow } from '../../plugins/session.ts';
import { bookingTime } from '../bookings/time.ts';
import type { NotificationService } from '../notifications/service.ts';
import { findPlayers, fullName } from '../social/players.ts';
import { Ratings } from './ratings.ts';
import { isChangeLive, isResultWindowOpen } from './load.ts';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

type EntryRow = typeof bookingPlayers.$inferSelect;
type ResultRow = typeof matchResults.$inferSelect;
type Tx = Parameters<Parameters<typeof transactionWithRetry>[1]>[0];
const BATCH = 50;

/**
 * Results of matches. One player enters it; it counts when one of the other team says it is true,
 * or when nobody says it is not within 24 hours. A result that is turned down can be entered
 * again for a week after the match. One that counts can be corrected for a week: the correction
 * is a proposal, the result stays as it is until one of the other team says yes, and silence
 * never accepts it.
 */
export class ResultService {
  private isTicking = false;

  constructor(
    private readonly db: Db,
    private readonly notifications: NotificationService,
    private readonly background: BackgroundTasks,
    private readonly realtime: Realtime,
    private readonly ratings: Ratings,
    private readonly log: FastifyBaseLogger,
  ) {}

  /** Only says whether a score is possible. Nothing is saved. */
  check(input: ScoreInput): ScoreCheck {
    return checkScore(input);
  }

  async submit(user: UserRow, bookingId: string, input: ResultInput): Promise<void> {
    const score = checkScore(input);
    if (!score.isValid || !score.winner) throw new AppError(400, 'result_score_invalid');
    const now = new Date();
    const { winner } = score;

    const outcome = await transactionWithRetry(this.db, async (tx) => {
      const { booking, club, joined, capacity } = await this.lockMatch(tx, user, bookingId);
      if (booking.endsAt > now) throw new AppError(409, 'result_too_early');
      if (!isResultWindowOpen(booking.endsAt, now)) throw new AppError(409, 'result_too_late');
      const { teamOf } = this.arrange(joined, capacity, input);

      const [existing] = await tx.select().from(matchResults).where(eq(matchResults.bookingId, bookingId));
      if (existing && existing.status !== 'rejected') throw new AppError(409, 'result_exists');

      const mine = joined.find((entry) => entry.userId === user.id)!;
      const myTeam = teamOf(mine.id);
      const opponents = joined.filter((entry) => teamOf(entry.id) !== myTeam && entry.userId !== null);
      // Opponents who are only guests cannot answer: it counts at once (and is never competitive).
      const isAtOnce = opponents.length === 0;

      const values = {
        status: isAtOnce ? ('confirmed' as const) : ('pending' as const),
        format: input.format,
        sets: input.sets.map(({ a: first, b: second, superTieBreak }) => ({ a: first, b: second, ...(superTieBreak && { superTieBreak }) })),
        winner,
        setsA: score.setsA,
        setsB: score.setsB,
        isCompetitive: input.isCompetitive,
        submittedBy: user.id,
        submittedAt: now,
        decidedBy: null,
        decidedAt: isAtOnce ? now : null,
        ratingPending: isAtOnce && input.isCompetitive,
        confirmsAt: new Date(now.getTime() + RESULT_AUTO_CONFIRM_HOURS * HOUR_MS),
      };
      let resultId: string;
      if (existing) {
        resultId = existing.id;
        await tx.update(matchResults).set(values).where(eq(matchResults.id, resultId));
        await tx.delete(matchResultPlayers).where(eq(matchResultPlayers.resultId, resultId));
      } else {
        [{ id: resultId }] = (await tx.insert(matchResults).values({ bookingId, ...values }).$returningId()) as [{ id: string }];
      }
      await tx.insert(matchResultPlayers).values(
        joined.map((entry) => ({ resultId, entryId: entry.id, userId: entry.userId, team: teamOf(entry.id) })),
      );
      const { date, start } = bookingTime(booking, club.timezone);
      return {
        people: joined.flatMap((entry) => entry.userId ?? []),
        opponents: opponents.flatMap((entry) => entry.userId ?? []),
        match: { id: bookingId, clubName: club.name, date, start },
      };
    });

    this.background.run('result entered', async () => {
      const actor = (await findPlayers(this.db, [user.id])).get(user.id);
      await this.notifications.send(outcome.opponents, 'result_submitted', {
        match: outcome.match,
        ...(actor && { actor: { id: actor.id, name: fullName(actor) } }),
      });
      this.realtime.send(outcome.people, 'match', bookingId);
    });
  }

  /** One of the other team says that the score is true, or that it is not. */
  async answer(user: UserRow, bookingId: string, accept: boolean): Promise<void> {
    const now = new Date();
    const outcome = await transactionWithRetry(this.db, async (tx) => {
      await tx.select({ id: bookings.id }).from(bookings).where(eq(bookings.id, bookingId)).for('update');
      const [result] = await tx.select().from(matchResults).where(eq(matchResults.bookingId, bookingId));
      if (!result) throw notFound();
      const players = await tx.select().from(matchResultPlayers).where(eq(matchResultPlayers.resultId, result.id));
      const me = players.find((player) => player.userId === user.id);
      if (!me) throw notFound();
      const submitter = players.find((player) => player.userId === result.submittedBy);
      if (result.status !== 'pending' || !submitter || submitter.team === me.team) throw new AppError(403, 'result_not_allowed');
      await tx
        .update(matchResults)
        .set({ status: accept ? 'confirmed' : 'rejected', decidedBy: user.id, decidedAt: now, ratingPending: accept && result.isCompetitive })
        .where(eq(matchResults.id, result.id));
      return { players, submitter: result.submittedBy };
    });
    this.afterDecision(bookingId, accept ? 'result_confirmed' : 'result_rejected', outcome.players.flatMap((player) => player.userId ?? []), user);
  }

  /** Called with the payment check. Results that nobody turned down count after 24 hours. */
  async tick(): Promise<void> {
    if (this.isTicking) return;
    this.isTicking = true;
    try {
      // Catches up on results that were marked while no server could work them in.
      await this.ratings.run();
      const due = await this.db
        .select()
        .from(matchResults)
        .where(and(eq(matchResults.status, 'pending'), lte(matchResults.confirmsAt, new Date())))
        .limit(BATCH);
      for (const result of due) {
        try {
          const now = new Date();
          const [claimed] = await this.db
            .update(matchResults)
            .set({ status: 'confirmed', decidedAt: now, ratingPending: result.isCompetitive })
            .where(and(eq(matchResults.id, result.id), eq(matchResults.status, 'pending')));
          if (claimed.affectedRows === 0) continue;
          const players = await this.db.select().from(matchResultPlayers).where(eq(matchResultPlayers.resultId, result.id));
          this.afterDecision(result.bookingId, 'result_confirmed', players.flatMap((player) => player.userId ?? []), null);
        } catch (error) {
          this.log.error({ err: error, resultId: result.id }, 'Could not confirm a result');
        }
      }
    } finally {
      this.isTicking = false;
    }
  }


  /**
   * Proposes another score or other teams for a result that counts. It changes nothing until one
   * of the other team says yes; when the other team has no account to say it, it counts at once.
   */
  async propose(user: UserRow, bookingId: string, input: ResultInput): Promise<void> {
    const score = checkScore(input);
    if (!score.isValid || !score.winner) throw new AppError(400, 'result_score_invalid');
    const now = new Date();
    const { winner } = score;

    const outcome = await transactionWithRetry(this.db, async (tx) => {
      const { booking, joined, capacity } = await this.lockMatch(tx, user, bookingId);
      if (booking.endsAt > now) throw new AppError(409, 'result_too_early');
      if (now.getTime() > booking.endsAt.getTime() + RESULT_CHANGE_DAYS * DAY_MS) throw new AppError(409, 'result_too_late');
      const [result] = await tx.select().from(matchResults).where(eq(matchResults.bookingId, bookingId));
      if (!result) throw notFound();
      if (result.status !== 'confirmed') throw new AppError(403, 'result_not_allowed');
      if (result.change && isChangeLive(result.change, now)) throw new AppError(409, 'result_change_pending');
      const { a, b, teamOf } = this.arrange(joined, capacity, input);

      const current = await tx.select().from(matchResultPlayers).where(eq(matchResultPlayers.resultId, result.id));
      const isSame =
        input.format === result.format &&
        input.isCompetitive === result.isCompetitive &&
        JSON.stringify(normalised(input.sets)) === JSON.stringify(normalised(result.sets)) &&
        joined.every((entry) => current.find((row) => row.entryId === entry.id)?.team === teamOf(entry.id));
      if (isSame) throw new AppError(409, 'result_exists');

      const record: ResultChangeRecord = {
        submittedBy: user.id,
        submittedAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + RESULT_CHANGE_ANSWER_DAYS * DAY_MS).toISOString(),
        format: input.format,
        sets: normalised(input.sets),
        winner,
        setsA: score.setsA,
        setsB: score.setsB,
        isCompetitive: input.isCompetitive,
        teamA: a,
        teamB: b,
      };
      const mine = joined.find((entry) => entry.userId === user.id)!;
      const opponents = joined.filter((entry) => teamOf(entry.id) !== teamOf(mine.id) && entry.userId !== null);
      const isAtOnce = opponents.length === 0;
      if (isAtOnce) await this.apply(tx, result, record, joined, user.id, now);
      else await tx.update(matchResults).set({ change: record }).where(eq(matchResults.id, result.id));
      return {
        isAtOnce,
        people: joined.flatMap((entry) => entry.userId ?? []),
        opponents: opponents.flatMap((entry) => entry.userId ?? []),
      };
    });
    if (outcome.isAtOnce) this.afterDecision(bookingId, 'result_change_confirmed', outcome.people, user);
    else this.afterDecision(bookingId, 'result_change_submitted', outcome.opponents, user, outcome.people);
  }

  /** One of the team the correction is against says that it is right, or that it is not. */
  async answerChange(user: UserRow, bookingId: string, accept: boolean): Promise<void> {
    const now = new Date();
    const outcome = await transactionWithRetry(this.db, async (tx) => {
      const { joined } = await this.lockMatch(tx, user, bookingId);
      const [result] = await tx.select().from(matchResults).where(eq(matchResults.bookingId, bookingId));
      const change = result?.change;
      if (!result || !change || !isChangeLive(change, now)) throw notFound();
      const mine = joined.find((entry) => entry.userId === user.id)!;
      const proposer = joined.find((entry) => entry.userId === change.submittedBy);
      const sideOf = (entryId: string) => (change.teamA.includes(entryId) ? 'a' : 'b');
      // The other team in what is proposed: whoever it moves to the proposer's side is not asked.
      if (!proposer || sideOf(mine.id) === sideOf(proposer.id)) throw new AppError(403, 'result_not_allowed');
      if (accept) await this.apply(tx, result, change, joined, user.id, now);
      else await tx.update(matchResults).set({ change: null }).where(eq(matchResults.id, result.id));
      return { people: joined.flatMap((entry) => entry.userId ?? []), proposer: change.submittedBy };
    });
    if (accept) this.afterDecision(bookingId, 'result_change_confirmed', outcome.people, user);
    else this.afterDecision(bookingId, 'result_change_rejected', [outcome.proposer], user, outcome.people);
  }

  /** Whoever proposed a correction can take it back before it is answered. */
  async withdrawChange(user: UserRow, bookingId: string): Promise<void> {
    const people = await transactionWithRetry(this.db, async (tx) => {
      const { joined } = await this.lockMatch(tx, user, bookingId);
      const [result] = await tx.select().from(matchResults).where(eq(matchResults.bookingId, bookingId));
      if (!result?.change || !isChangeLive(result.change, new Date()) || result.change.submittedBy !== user.id) throw notFound();
      await tx.update(matchResults).set({ change: null }).where(eq(matchResults.id, result.id));
      return joined.flatMap((entry) => entry.userId ?? []);
    });
    this.realtime.send(people, 'match', bookingId);
  }

  /** The match, locked so that two changes at once cannot both be saved. For its players only. */
  private async lockMatch(tx: Tx, user: UserRow, bookingId: string) {
    const [found] = await tx
      .select({ booking: bookings, club: clubs })
      .from(bookings)
      .innerJoin(clubs, eq(clubs.id, bookings.clubId))
      .where(eq(bookings.id, bookingId))
      .for('update');
    if (!found) throw notFound();
    const { booking, club } = found;
    const entries = await tx.select().from(bookingPlayers).where(eq(bookingPlayers.bookingId, bookingId));
    const joined = entries.filter((entry) => entry.status === 'joined');
    if (!joined.some((entry) => entry.userId === user.id)) throw notFound();
    if (booking.kind !== 'player' || booking.status !== 'confirmed') throw new AppError(403, 'result_not_allowed');
    const [court] = await tx.select({ type: courts.type }).from(courts).where(eq(courts.id, booking.courtId));
    const capacity = matchCapacity(court!.type);
    if (joined.length !== capacity) throw new AppError(400, 'result_teams_invalid');
    return { booking, club, joined, capacity };
  }

  /** Everyone who played is on exactly one team, the teams are of the same size, and no guest decides a level. */
  private arrange(joined: EntryRow[], capacity: number, input: ResultInput) {
    const a = [...new Set(input.teamA)];
    const b = [...new Set(input.teamB)];
    const all = [...a, ...b];
    const places = new Set(joined.map((entry) => entry.id));
    if (
      a.length !== input.teamA.length ||
      b.length !== input.teamB.length ||
      a.length !== capacity / 2 ||
      b.length !== capacity / 2 ||
      new Set(all).size !== capacity ||
      !all.every((id) => places.has(id))
    ) {
      throw new AppError(400, 'result_teams_invalid');
    }
    // A guest cannot say that the score is true, so nobody's level may depend on one.
    if (input.isCompetitive && joined.some((entry) => entry.userId === null)) throw new AppError(400, 'result_guests_competitive');
    return { a, b, teamOf: (entryId: string): ResultTeam => (a.includes(entryId) ? 'a' : 'b') };
  }

  /** The correction becomes the result. */
  private async apply(tx: Tx, result: ResultRow, change: ResultChangeRecord, joined: EntryRow[], decidedBy: string, now: Date) {
    await tx
      .update(matchResults)
      .set({
        format: change.format,
        sets: change.sets,
        winner: change.winner,
        setsA: change.setsA,
        setsB: change.setsB,
        isCompetitive: change.isCompetitive,
        change: null,
        changedAt: now,
        // Whatever it was before, the matches from this one on are worked out again.
        ratingPending: true,
        decidedBy,
        decidedAt: now,
      })
      .where(eq(matchResults.id, result.id));
    await tx.delete(matchResultPlayers).where(eq(matchResultPlayers.resultId, result.id));
    await tx.insert(matchResultPlayers).values(
      joined.map((entry) => ({
        resultId: result.id,
        entryId: entry.id,
        userId: entry.userId,
        team: change.teamA.includes(entry.id) ? ('a' as const) : ('b' as const),
      })),
    );
  }

  /** `tellTo` hear of it in a notification, `everyone` (by default the same) load the match again. */
  private afterDecision(bookingId: string, type: NotificationType, tellTo: string[], actor: UserRow | null, everyone: string[] = tellTo): void {
    this.background.run('levels', () => this.ratings.run());
    this.background.run(type, async () => {
      const [row] = await this.db
        .select({ booking: bookings, club: clubs })
        .from(bookings)
        .innerJoin(clubs, eq(clubs.id, bookings.clubId))
        .where(eq(bookings.id, bookingId));
      if (!row) return;
      const { date, start } = bookingTime(row.booking, row.club.timezone);
      const named = actor && (await findPlayers(this.db, [actor.id])).get(actor.id);
      // Whoever said it is not told: they know.
      const others = tellTo.filter((id) => id !== actor?.id);
      await this.notifications.send(others, type, {
        match: { id: bookingId, clubName: row.club.name, date, start },
        ...(named && { actor: { id: named.id, name: fullName(named) } }),
      });
      this.realtime.send([...new Set([...tellTo, ...everyone])], 'match', bookingId);
    });
  }
}

/** Sets as they are stored: no flag that is off. */
const normalised = (sets: { a: number; b: number; superTieBreak?: boolean }[]) =>
  sets.map(({ a, b, superTieBreak }) => ({ a, b, ...(superTieBreak && { superTieBreak }) }));
