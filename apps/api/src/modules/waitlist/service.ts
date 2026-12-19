import {
  freeOption,
  isFreeAt,
  slotMoments,
  toLocal,
  WAITLIST_MAX_PER_LIST,
  WAITLIST_MAX_PER_PLAYER,
  type JoinWaitlistInput,
  type WaitlistEntry,
} from '@bookpadel/shared';
import { and, asc, count, eq, gt, inArray, isNull, lte } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Config } from '../../config.ts';
import { transactionWithRetry, type Db } from '../../db/client.ts';
import { bookingPlayers, bookings, bookingSlots, clubs, courts, users, waitlistEntries } from '../../db/schema.ts';
import { AppError, notFound, unauthenticated } from '../../errors.ts';
import type { Mailer } from '../../lib/mailer.ts';
import { groupBy } from '../../lib/group-by.ts';
import { waitlistFreeMail } from '../../lib/waitlist-emails.ts';
import type { UserRow } from '../../plugins/session.ts';
import { freeStartsByCourt, isBookableDate, waitableAt } from '../clubs/free-times.ts';
import { loadSchedules } from '../clubs/schedules.ts';
import type { NotificationService } from '../notifications/service.ts';

type EntryRow = typeof waitlistEntries.$inferSelect;
type ClubRow = typeof clubs.$inferSelect;
type Told = Pick<UserRow, 'id' | 'email' | 'firstName' | 'locale'>;

const MINUTE_MS = 60_000;
const NONE: ReadonlySet<number> = new Set();
/** Moments in one query: the list is sent to the database. */
const MOMENTS_PER_QUERY = 500;

const toEntry = (row: EntryRow, club: Pick<ClubRow, 'name' | 'timezone'>): WaitlistEntry => {
  const { date, minute } = toLocal(row.startsAt, club.timezone);
  return {
    id: row.id,
    clubId: row.clubId,
    clubName: club.name,
    date,
    start: minute,
    duration: row.duration,
    createdAt: row.createdAt.toISOString(),
    notified: row.notifiedAt !== null,
  };
};

/**
 * Players waiting for a time with no free court. Nothing is held for them. Court time is given
 * back in several places (a player or the club cancelling, a payment page that ran out, a deleted
 * account), so instead of hooking each one, `tick` looks at the courts every 15 seconds like it
 * does for everything else that is due: nothing can be lost between two systems.
 */
export class WaitlistService {
  private isRunning = false;

  constructor(
    private readonly db: Db,
    private readonly mailer: Mailer,
    private readonly config: Config,
    private readonly notifications: NotificationService,
    private readonly log: FastifyBaseLogger,
  ) {}

  async list(userId: string): Promise<WaitlistEntry[]> {
    const rows = await this.db
      .select({ entry: waitlistEntries, club: clubs })
      .from(waitlistEntries)
      .innerJoin(clubs, eq(clubs.id, waitlistEntries.clubId))
      .where(and(eq(waitlistEntries.userId, userId), gt(waitlistEntries.startsAt, new Date())))
      .orderBy(asc(waitlistEntries.startsAt), asc(waitlistEntries.id));
    return rows.map(({ entry, club }) => toEntry(entry, club));
  }

  /** Joining twice is the same as once. */
  async join(player: UserRow, input: JoinWaitlistInput): Promise<WaitlistEntry> {
    const { clubId, date, start, duration } = input;
    return transactionWithRetry(this.db, async (tx) => {
      const now = new Date();
      // Locks first, as everywhere: what is counted afterwards is up to date.
      const [locked] = await tx.select({ status: users.status }).from(users).where(eq(users.id, player.id)).for('update');
      if (locked?.status !== 'active') throw unauthenticated();
      const [club] = await tx.select().from(clubs).where(and(eq(clubs.id, clubId), eq(clubs.status, 'approved'))).for('update');
      if (!club) throw notFound();

      const slots = slotMoments(date, start, duration, club.timezone);
      if (!slots || !club.durations.includes(duration) || !isBookableDate(club, date, now)) {
        throw new AppError(409, 'slot_unavailable');
      }
      const courtRows = await tx.select().from(courts).where(and(eq(courts.clubId, club.id), eq(courts.isActive, true)));
      const schedules = await loadSchedules(tx, [club.id]);
      const schedule = schedules.get(club.id)!;
      const free = await freeStartsByCourt(tx, [club], courtRows, schedules, date, now);
      const time = { start, duration };
      if (isFreeAt([...free.values()], time)) throw new AppError(409, 'slot_free');
      if (!waitableAt(club, courtRows, schedule, free, date, now).some((item) => item.start === start && item.duration === duration)) {
        throw new AppError(409, 'slot_unavailable');
      }

      const startsAt = slots[0]!;
      const same = and(
        eq(waitlistEntries.clubId, club.id),
        eq(waitlistEntries.startsAt, startsAt),
        eq(waitlistEntries.duration, duration),
      );
      const [existing] = await tx.select().from(waitlistEntries).where(and(same, eq(waitlistEntries.userId, player.id)));
      if (existing) return toEntry(existing, club);

      const [mine] = await tx
        .select({ total: count() })
        .from(waitlistEntries)
        .where(and(eq(waitlistEntries.userId, player.id), gt(waitlistEntries.startsAt, now)));
      if (mine!.total >= WAITLIST_MAX_PER_PLAYER) throw new AppError(409, 'waitlist_limit');
      const [list] = await tx.select({ total: count() }).from(waitlistEntries).where(same);
      if (list!.total >= WAITLIST_MAX_PER_LIST) throw new AppError(409, 'waitlist_full');

      const [created] = await tx.insert(waitlistEntries).values({ userId: player.id, clubId: club.id, startsAt, duration }).$returningId();
      const [row] = await tx.select().from(waitlistEntries).where(eq(waitlistEntries.id, created!.id));
      return toEntry(row!, club);
    });
  }

  /** Leaving a list one is not on is the same as leaving it, and nobody can remove someone else's entry. */
  async leave(userId: string, entryId: string): Promise<void> {
    await this.db.delete(waitlistEntries).where(and(eq(waitlistEntries.id, entryId), eq(waitlistEntries.userId, userId)));
  }

  /** Called with every 15-second check. */
  async tick(now = new Date()): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    try {
      // Nothing to wait for once the time has started.
      await this.db.delete(waitlistEntries).where(lte(waitlistEntries.startsAt, now));
      await this.tellWaiting(now);
    } finally {
      this.isRunning = false;
    }
  }

  private async tellWaiting(now: Date): Promise<void> {
    // Each club once, not copied onto every entry that waits at it.
    const entryRows = await this.db
      .select({
        entry: waitlistEntries,
        user: { id: users.id, email: users.email, firstName: users.firstName, locale: users.locale },
      })
      .from(waitlistEntries)
      .innerJoin(users, eq(users.id, waitlistEntries.userId))
      // Whoever is suspended is neither told nor forgotten: the entry ends when its time does.
      .where(eq(users.status, 'active'));
    if (entryRows.length === 0) return;
    const clubRows = await this.db
      .select()
      .from(clubs)
      .where(and(inArray(clubs.id, [...new Set(entryRows.map(({ entry }) => entry.clubId))]), eq(clubs.status, 'approved')));
    const clubsById = new Map(clubRows.map((club) => [club.id, club]));
    const rows = entryRows.flatMap(({ entry, user }) => {
      const club = clubsById.get(entry.clubId);
      return club ? [{ entry, club, user }] : [];
    });
    if (rows.length === 0) return;

    const stillPlaying = await this.playing(rows.map((row) => row.user.id), now);
    const byClub = groupBy(rows, (row) => row.club.id);
    for (const clubRows of byClub.values()) {
      const club = clubRows[0]!.club;
      const courtRows = await this.db.select().from(courts).where(and(eq(courts.clubId, club.id), eq(courts.isActive, true)));
      const schedule = (await loadSchedules(this.db, [club.id])).get(club.id)!;
      // Only the times people wait for are looked at, not every time of the day.
      const times = clubRows.map(({ entry, user }) => {
        const { date, minute } = toLocal(entry.startsAt, club.timezone);
        return { entry, user, date, minute, slots: slotMoments(date, minute, entry.duration, club.timezone) };
      });
      const taken = await this.takenSlots(
        courtRows.map((court) => court.id),
        times.flatMap((time) => time.slots ?? []),
      );
      const bookable = new Map<string, boolean>();
      // One message for each player and start, whatever lengths they asked for.
      const told = new Set<string>();
      const sorted = [...times].sort((a, b) => b.entry.duration - a.entry.duration);
      for (const { entry, user, date, minute, slots } of sorted) {
        try {
          const endsAt = new Date(entry.startsAt.getTime() + entry.duration * MINUTE_MS);
          // Whoever has a match at that time no longer waits for it.
          if (stillPlaying.get(user.id)?.some((other) => other.startsAt < endsAt && other.endsAt > entry.startsAt)) {
            await this.db.delete(waitlistEntries).where(eq(waitlistEntries.id, entry.id));
            continue;
          }
          if (!bookable.has(date)) bookable.set(date, isBookableDate(club, date, now));
          const isFree =
            bookable.get(date)! &&
            courtRows.some(
              (court) =>
                freeOption({ schedule, courtId: court.id, date, start: minute, duration: entry.duration, slots, now, taken: taken.get(court.id) ?? NONE }) !== null,
            );
          if (!isFree && entry.notifiedAt) {
            // Full again, so the next court given back is worth telling them.
            await this.db.update(waitlistEntries).set({ notifiedAt: null }).where(eq(waitlistEntries.id, entry.id));
          } else if (isFree && !entry.notifiedAt) {
            const key = `${user.id}:${entry.startsAt.getTime()}`;
            await this.tell(entry, club, user, date, minute, endsAt, now, told.has(key));
            told.add(key);
          }
        } catch (error) {
          this.log.error({ err: error }, 'Could not check a waiting list entry');
        }
      }
    }
  }

  /** Told once, however many servers look: the first to mark it does. */
  private async tell(entry: EntryRow, club: ClubRow, user: Told, date: string, start: number, endsAt: Date, now: Date, isRepeat: boolean) {
    const [claimed] = await this.db
      .update(waitlistEntries)
      .set({ notifiedAt: now })
      .where(and(eq(waitlistEntries.id, entry.id), isNull(waitlistEntries.notifiedAt)));
    if (claimed.affectedRows === 0 || isRepeat) return;
    await this.notifications.send([user.id], 'waitlist_free', {
      waitlist: { clubId: club.id, clubName: club.name, date, start, duration: entry.duration },
    });
    const link = `${this.config.APP_URL}/clubs/${club.id}?date=${date}&start=${start}&duration=${entry.duration}`;
    await this.mailer.send({
      to: user.email,
      ...waitlistFreeMail(user.locale, user.firstName, { club: club.name, address: `${club.address}, ${club.city}`, startsAt: entry.startsAt, endsAt, timezone: club.timezone }, link),
    });
  }

  /** For each court, which of these half hours are taken. Only those are read, not the whole calendar. */
  private async takenSlots(courtIds: string[], moments: Date[]): Promise<Map<string, Set<number>>> {
    const taken = new Map<string, Set<number>>(courtIds.map((id) => [id, new Set()]));
    const wanted = [...new Set(moments.map((moment) => moment.getTime()))];
    if (courtIds.length === 0) return taken;
    for (let from = 0; from < wanted.length; from += MOMENTS_PER_QUERY) {
      const rows = await this.db
        .select({ courtId: bookingSlots.courtId, startsAt: bookingSlots.startsAt })
        .from(bookingSlots)
        .where(
          and(
            inArray(bookingSlots.courtId, courtIds),
            inArray(bookingSlots.startsAt, wanted.slice(from, from + MOMENTS_PER_QUERY).map((moment) => new Date(moment))),
          ),
        );
      for (const row of rows) taken.get(row.courtId)!.add(row.startsAt.getTime());
    }
    return taken;
  }

  /** When each of these players has a match that has not ended. */
  private async playing(userIds: string[], now: Date): Promise<Map<string, { startsAt: Date; endsAt: Date }[]>> {
    const rows = await this.db
      .select({ userId: bookingPlayers.userId, startsAt: bookings.startsAt, endsAt: bookings.endsAt })
      .from(bookingPlayers)
      .innerJoin(bookings, eq(bookings.id, bookingPlayers.bookingId))
      .where(
        and(
          inArray(bookingPlayers.userId, [...new Set(userIds)]),
          eq(bookingPlayers.status, 'joined'),
          inArray(bookings.status, ['pending', 'confirmed']),
          gt(bookings.endsAt, now),
        ),
      );
    return groupBy(rows, (row) => row.userId!);
  }
}
