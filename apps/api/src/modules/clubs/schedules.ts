import type { BookableSchedule, OpeningInterval, PriceRule } from '@bookpadel/shared';
import { inArray } from 'drizzle-orm';
import type { Db, Transaction } from '../../db/client.ts';
import { closures, openingHours, priceRules } from '../../db/schema.ts';

interface Schedule extends BookableSchedule {
  hours: OpeningInterval[];
  priceRules: PriceRule[];
  closures: { startDate: string; endDate: string }[];
}

/** Everything that decides when clubs can be booked and for how much, for many clubs at once. */
export async function loadSchedules(db: Db | Transaction, clubIds: string[]): Promise<Map<string, Schedule>> {
  const schedules = new Map<string, Schedule>(
    clubIds.map((id) => [id, { hours: [], priceRules: [], closures: [] }]),
  );
  if (clubIds.length === 0) return schedules;
  const hours = await db.select().from(openingHours).where(inArray(openingHours.clubId, clubIds));
  for (const { clubId, weekday, start, end } of hours) schedules.get(clubId)!.hours.push({ weekday, start, end });
  const rules = await db.select().from(priceRules).where(inArray(priceRules.clubId, clubIds));
  for (const { clubId, courtId, weekdays, start, end, pricePerHour } of rules) {
    schedules.get(clubId)!.priceRules.push({ courtId, weekdays, start, end, pricePerHour });
  }
  const closed = await db.select().from(closures).where(inArray(closures.clubId, clubIds));
  for (const { clubId, startDate, endDate } of closed) schedules.get(clubId)!.closures.push({ startDate, endDate });
  return schedules;
}
