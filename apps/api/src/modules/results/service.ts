import {
  checkScore,
  matchCapacity,
  RESULT_AUTO_CONFIRM_HOURS,
  type NotificationType,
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
import { isResultWindowOpen } from './load.ts';

const HOUR_MS = 60 * 60 * 1000;
const BATCH = 50;

/**
 * Results of matches. One player enters it; it counts when one of the other team says it is true,
 * or when nobody says it is not within 24 hours. A result that is turned down can be entered
 * again for a week after the match; one that counts cannot be changed.
 */
export class ResultService {
  private isTicking = false;

  constructor(
    private readonly db: Db,
    private readonly notifications: NotificationService,
    private readonly background: BackgroundTasks,
    private readonly realtime: Realtime,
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
      // The lock first: two entries at once cannot both be saved.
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
      if (booking.endsAt > now) throw new AppError(409, 'result_too_early');
      if (!isResultWindowOpen(booking.endsAt, now)) throw new AppError(409, 'result_too_late');
      const [court] = await tx.select({ type: courts.type }).from(courts).where(eq(courts.id, booking.courtId));
      const capacity = matchCapacity(court!.type);
      if (joined.length !== capacity) throw new AppError(400, 'result_teams_invalid');

      // Everyone who played is on exactly one team, and the teams are of the same size.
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
      const hasGuest = joined.some((entry) => entry.userId === null);
      if (input.isCompetitive && hasGuest) throw new AppError(400, 'result_guests_competitive');

      const [existing] = await tx.select().from(matchResults).where(eq(matchResults.bookingId, bookingId));
      if (existing && existing.status !== 'rejected') throw new AppError(409, 'result_exists');

      const teamOf = (entryId: string): ResultTeam => (a.includes(entryId) ? 'a' : 'b');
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
        .set({ status: accept ? 'confirmed' : 'rejected', decidedBy: user.id, decidedAt: now })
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
            .set({ status: 'confirmed', decidedAt: now })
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

  private afterDecision(bookingId: string, type: NotificationType, people: string[], actor: UserRow | null): void {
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
      const others = people.filter((id) => id !== actor?.id);
      await this.notifications.send(others, type, {
        match: { id: bookingId, clubName: row.club.name, date, start },
        ...(named && { actor: { id: named.id, name: fullName(named) } }),
      });
      this.realtime.send(people, 'match', bookingId);
    });
  }
}
