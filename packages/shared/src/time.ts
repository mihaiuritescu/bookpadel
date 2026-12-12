import { DAY_MINUTES } from './constants.ts';

// Calendar dates are "YYYY-MM-DD" strings without a time zone. Together with
// minutes after midnight and a zone they name one moment.

const MINUTE_MS = 60_000;
const DAY_MS = DAY_MINUTES * MINUTE_MS;

const dateToUtcMs = (date: string) => Date.parse(`${date}T00:00:00Z`);

export const addDays = (date: string, days: number) =>
  new Date(dateToUtcMs(date) + days * DAY_MS).toISOString().slice(0, 10);

export const daysBetween = (from: string, to: string) => Math.round((dateToUtcMs(to) - dateToUtcMs(from)) / DAY_MS);

/** Monday is 1, Sunday is 7. */
export const weekdayOf = (date: string) => new Date(dateToUtcMs(date)).getUTCDay() || 7;

const formatters = new Map<string, Intl.DateTimeFormat>();

// Looking up an offset is slow and a search needs thousands of them, mostly the
// same ones. Offsets only ever change on a quarter of an hour.
const QUARTER_MS = 15 * MINUTE_MS;
const offsets = new Map<string, number>();

/** What a clock in that zone shows, written as if it were UTC. */
function wallClockMs(ms: number, timezone: string): number {
  const quarter = Math.floor(ms / QUARTER_MS) * QUARTER_MS;
  const key = `${timezone} ${quarter}`;
  let offset = offsets.get(key);
  if (offset === undefined) {
    if (offsets.size > 20_000) offsets.clear();
    offset = readClockMs(quarter, timezone) - quarter;
    offsets.set(key, offset);
  }
  return Math.floor(ms / MINUTE_MS) * MINUTE_MS + offset;
}

function readClockMs(ms: number, timezone: string): number {
  let formatter = formatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    });
    formatters.set(timezone, formatter);
  }
  const part: Record<string, number> = {};
  for (const { type, value } of formatter.formatToParts(ms)) part[type] = Number(value);
  return Date.UTC(part.year!, part.month! - 1, part.day!, part.hour!, part.minute!);
}

export interface LocalTime {
  date: string;
  minute: number;
}

export function toLocal(moment: Date, timezone: string): LocalTime {
  const clock = new Date(wallClockMs(moment.getTime(), timezone));
  return { date: clock.toISOString().slice(0, 10), minute: clock.getUTCHours() * 60 + clock.getUTCMinutes() };
}

export const todayIn = (timezone: string, now = new Date()) => toLocal(now, timezone).date;

/**
 * The moment a clock in that zone shows this time. Minutes past 24:00 continue
 * into the next day. Returns null for the hour skipped when clocks go forward,
 * and the first of the two moments when they go back.
 */
export function toMoment(date: string, minute: number, timezone: string): Date | null {
  const wanted = dateToUtcMs(date) + minute * MINUTE_MS;
  // The offset just before and just after cover any clock change in between.
  const candidates = [wanted - DAY_MS, wanted + DAY_MS]
    .map((near) => wanted - (wallClockMs(near, timezone) - near))
    .filter((ms) => wallClockMs(ms, timezone) === wanted);
  return candidates.length > 0 ? new Date(Math.min(...candidates)) : null;
}
