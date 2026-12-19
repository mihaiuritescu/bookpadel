import { DAY_MINUTES, SLOT_MINUTES } from './constants.ts';
import { hourlyPriceAt, type OpeningInterval, type PriceRule } from './schedule.ts';
import { addDays, toMoment, weekdayOf } from './time.ts';

export interface BookableSchedule {
  hours: readonly OpeningInterval[];
  priceRules: readonly PriceRule[];
  closures: readonly { startDate: string; endDate: string }[];
}

/**
 * The price in bani of playing at that time, or null if the club is closed or
 * has no price for any part of it. Each half hour costs what its interval says.
 * Playing past midnight continues into the next day's opening hours.
 */
export function quoteBooking(
  schedule: BookableSchedule,
  courtId: string,
  date: string,
  start: number,
  duration: number,
): number | null {
  let total = 0;
  for (let time = start; time < start + duration; time += SLOT_MINUTES) {
    const day = addDays(date, Math.floor(time / DAY_MINUTES));
    const minute = time % DAY_MINUTES;
    const weekday = weekdayOf(day);
    if (schedule.closures.some((closure) => closure.startDate <= day && day <= closure.endDate)) return null;
    const isOpen = schedule.hours.some(
      (interval) => interval.weekday === weekday && interval.start <= minute && minute < interval.end,
    );
    if (!isOpen) return null;
    const pricePerHour = hourlyPriceAt(schedule.priceRules, courtId, weekday, minute);
    if (pricePerHour === null) return null;
    total += (pricePerHour * SLOT_MINUTES) / 60;
  }
  return total;
}

/**
 * The moments of every half hour a booking covers, or null when the clocks
 * change in the middle of it, which makes its length ambiguous.
 */
export function slotMoments(date: string, start: number, duration: number, timezone: string): Date[] | null {
  const moments: Date[] = [];
  for (let time = start; time <= start + duration; time += SLOT_MINUTES) {
    const moment = toMoment(date, time, timezone);
    const previous = moments.at(-1);
    if (!moment || (previous && moment.getTime() - previous.getTime() !== SLOT_MINUTES * 60_000)) return null;
    moments.push(moment);
  }
  return moments.slice(0, -1);
}

export interface StartOption {
  duration: number;
  price: number;
}

export interface FreeStart {
  /** Minutes after midnight. */
  start: number;
  options: StartOption[];
}

/**
 * What it costs to book one court at one time, or null when it cannot be booked: the club has no
 * price for it, the clocks change inside it, it has started, or a half hour of it is taken. The one
 * rule for a free time: `freeStarts` and the waiting list both use it.
 */
export function freeOption(input: {
  schedule: BookableSchedule;
  courtId: string;
  date: string;
  start: number;
  duration: number;
  /** The half hours of the time, from `slotMoments`. */
  slots: readonly Date[] | null;
  now: Date;
  /** Start of every half hour already taken on this court, in milliseconds. */
  taken: ReadonlySet<number>;
}): StartOption | null {
  const { schedule, courtId, date, start, duration, slots, now, taken } = input;
  // Prices first: it is the cheap check and rules out most of the night.
  const price = quoteBooking(schedule, courtId, date, start, duration);
  if (price === null) return null;
  if (!slots || slots[0]! <= now || slots.some((slot) => taken.has(slot.getTime()))) return null;
  return { duration, price };
}

/** Every time one court can still be booked on a date. */
export function freeStarts(input: {
  schedule: BookableSchedule;
  durations: readonly number[];
  courtId: string;
  date: string;
  timezone: string;
  now: Date;
  /** Start of every half hour already taken on this court, in milliseconds. */
  taken: ReadonlySet<number>;
}): FreeStart[] {
  const { schedule, durations, courtId, date, timezone, now, taken } = input;
  const found: FreeStart[] = [];
  for (let start = 0; start < DAY_MINUTES; start += SLOT_MINUTES) {
    const options: StartOption[] = [];
    for (const duration of durations) {
      // Cheap checks first: most of the night has no price, so no moments are worked out for it.
      if (quoteBooking(schedule, courtId, date, start, duration) === null) continue;
      const slots = slotMoments(date, start, duration, timezone);
      const option = freeOption({ schedule, courtId, date, start, duration, slots, now, taken });
      if (option) options.push(option);
    }
    if (options.length > 0) found.push({ start, options });
  }
  return found;
}

/** A time and length that someone can ask for. */
export interface WaitableTime {
  /** Minutes after midnight. */
  start: number;
  duration: number;
}

/**
 * Times a player can wait for: the club prices them, the clocks do not change inside them, they
 * have not started, and no court is free for them. Where a court is free, the player books it.
 * `free` holds the free times of every court that takes bookings.
 */
export function waitableTimes(input: {
  schedule: BookableSchedule;
  durations: readonly number[];
  courtIds: readonly string[];
  date: string;
  timezone: string;
  now: Date;
  free: readonly (readonly FreeStart[])[];
}): WaitableTime[] {
  const { schedule, durations, courtIds, date, timezone, now, free } = input;
  const found: WaitableTime[] = [];
  for (let start = 0; start < DAY_MINUTES; start += SLOT_MINUTES) {
    for (const duration of durations) {
      const slots = slotMoments(date, start, duration, timezone);
      if (!slots || slots[0]! <= now) continue;
      if (!courtIds.some((courtId) => quoteBooking(schedule, courtId, date, start, duration) !== null)) continue;
      if (isFreeAt(free, { start, duration })) continue;
      found.push({ start, duration });
    }
  }
  return found;
}

/** Whether any of these courts has the time free. */
export function isFreeAt(free: readonly (readonly FreeStart[])[], time: WaitableTime): boolean {
  return free.some((starts) =>
    starts.some((entry) => entry.start === time.start && entry.options.some((option) => option.duration === time.duration)),
  );
}
