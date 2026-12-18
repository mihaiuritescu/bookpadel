import type { CalendarWaiting } from '@bookpadel/shared';
import { toLocal } from '@bookpadel/shared';
import { and, count, eq, gte, isNull, lt } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { waitlistEntries } from '../../db/schema.ts';

/** How many players still wait for each time of a day. The club never sees who. */
export async function waitingCounts(
  db: Db,
  club: { id: string; timezone: string },
  dayStart: Date,
  dayEnd: Date,
): Promise<CalendarWaiting[]> {
  const rows = await db
    .select({ startsAt: waitlistEntries.startsAt, duration: waitlistEntries.duration, total: count() })
    .from(waitlistEntries)
    .where(
      and(
        eq(waitlistEntries.clubId, club.id),
        gte(waitlistEntries.startsAt, dayStart),
        lt(waitlistEntries.startsAt, dayEnd),
        isNull(waitlistEntries.notifiedAt),
      ),
    )
    .groupBy(waitlistEntries.startsAt, waitlistEntries.duration);
  return rows
    .map(({ startsAt, duration, total }) => ({ start: toLocal(startsAt, club.timezone).minute, duration, count: total }))
    .sort((a, b) => a.start - b.start || a.duration - b.duration);
}
