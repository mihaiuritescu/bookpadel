import {
  daysBetween,
  freeStarts,
  todayIn,
  waitableTimes,
  type BookableSchedule,
  type FreeStart,
  type WaitableTime,
} from '@bookpadel/shared';
import { and, gte, inArray, lt } from 'drizzle-orm';
import type { Db, Transaction } from '../../db/client.ts';
import { bookingSlots, clubs, courts } from '../../db/schema.ts';

type ClubRow = typeof clubs.$inferSelect;
type CourtRow = typeof courts.$inferSelect;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whether players can book on that date yet. */
export function isBookableDate(club: Pick<ClubRow, 'timezone' | 'bookingWindowDays'>, date: string, now: Date): boolean {
  const daysAhead = daysBetween(todayIn(club.timezone, now), date);
  return daysAhead >= 0 && daysAhead <= club.bookingWindowDays;
}

/** Free times by court. Courts of clubs that do not take bookings for that date yet are left out. */
export async function freeStartsByCourt(
  db: Db | Transaction,
  clubRows: ClubRow[],
  courtRows: CourtRow[],
  schedules: Map<string, BookableSchedule>,
  date: string,
  now = new Date(),
): Promise<Map<string, FreeStart[]>> {
  const open = new Map(clubRows.filter((club) => isBookableDate(club, date, now)).map((club) => [club.id, club]));
  const bookable = courtRows.filter((court) => open.has(court.clubId));
  if (bookable.length === 0) return new Map();

  // A day either side covers every time zone and bookings past midnight.
  const day = Date.parse(`${date}T00:00:00Z`);
  const slotRows = await db
    .select({ courtId: bookingSlots.courtId, startsAt: bookingSlots.startsAt })
    .from(bookingSlots)
    .where(
      and(
        inArray(bookingSlots.courtId, bookable.map((court) => court.id)),
        gte(bookingSlots.startsAt, new Date(day - DAY_MS)),
        lt(bookingSlots.startsAt, new Date(day + 2 * DAY_MS)),
      ),
    );
  const taken = new Map(bookable.map((court) => [court.id, new Set<number>()]));
  for (const slot of slotRows) taken.get(slot.courtId)!.add(slot.startsAt.getTime());

  return new Map(
    bookable.map((court) => {
      const club = open.get(court.clubId)!;
      const starts = freeStarts({
        schedule: schedules.get(club.id)!,
        durations: club.durations,
        courtId: court.id,
        date,
        timezone: club.timezone,
        now,
        taken: taken.get(court.id)!,
      });
      return [court.id, starts];
    }),
  );
}

/** The times of one club that a player can wait for on a date, from the free times of its courts. */
export function waitableAt(
  club: ClubRow,
  courtRows: CourtRow[],
  schedule: BookableSchedule,
  free: Map<string, FreeStart[]>,
  date: string,
  now = new Date(),
): WaitableTime[] {
  if (!isBookableDate(club, date, now)) return [];
  return waitableTimes({
    schedule,
    durations: club.durations,
    courtIds: courtRows.map((court) => court.id),
    date,
    timezone: club.timezone,
    now,
    free: courtRows.map((court) => free.get(court.id) ?? []),
  });
}
