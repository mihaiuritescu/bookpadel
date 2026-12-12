import { SLOT_MINUTES } from './constants.ts';

// Times are minutes after local midnight, from 0 to 1440 (24:00).

export interface TimeRange {
  start: number;
  end: number;
}

export interface OpeningInterval extends TimeRange {
  weekday: number;
}

export interface PriceRule extends TimeRange {
  /** `null` applies to every court that has no price of its own at that time. */
  courtId: string | null;
  weekdays: number[];
  /** In bani. */
  pricePerHour: number;
}

/** A stretch of opening time with one price, or `null` where no price is set. */
export interface PriceBlock extends OpeningInterval {
  pricePerHour: number | null;
}

const overlaps = (a: TimeRange, b: TimeRange) => a.start < b.end && b.start < a.end;

/** Index of the first item that clashes with an earlier one, or -1. */
function firstClash<T>(items: readonly T[], clash: (a: T, b: T) => boolean): number {
  return items.findIndex((item, index) => items.slice(0, index).some((earlier) => clash(earlier, item)));
}

export const findHoursClash = (intervals: readonly OpeningInterval[]) =>
  firstClash(intervals, (a, b) => a.weekday === b.weekday && overlaps(a, b));

/** Two rules clash when both claim the same time for the same court. */
export const findPriceClash = (rules: readonly PriceRule[]) =>
  firstClash(
    rules,
    (a, b) => a.courtId === b.courtId && overlaps(a, b) && a.weekdays.some((day) => b.weekdays.includes(day)),
  );

/** The hourly price at one moment. A court's own price wins over the general one. */
export function hourlyPriceAt(
  rules: readonly PriceRule[],
  courtId: string | null,
  weekday: number,
  minute: number,
): number | null {
  const find = (owner: string | null) =>
    rules.find(
      (rule) =>
        rule.courtId === owner && rule.weekdays.includes(weekday) && rule.start <= minute && minute < rule.end,
    );
  return ((courtId !== null && find(courtId)) || find(null))?.pricePerHour ?? null;
}

/** Splits opening hours into stretches with the same price, in calendar order. */
export function priceBlocks(
  hours: readonly OpeningInterval[],
  rules: readonly PriceRule[],
  courtId: string | null,
): PriceBlock[] {
  const blocks: PriceBlock[] = [];
  const sorted = [...hours].sort((a, b) => a.weekday - b.weekday || a.start - b.start);
  for (const { weekday, start, end } of sorted) {
    for (let minute = start; minute < end; minute += SLOT_MINUTES) {
      const pricePerHour = hourlyPriceAt(rules, courtId, weekday, minute);
      const last = blocks.at(-1);
      if (last && last.weekday === weekday && last.end === minute && last.pricePerHour === pricePerHour) {
        last.end += SLOT_MINUTES;
      } else {
        blocks.push({ weekday, start: minute, end: minute + SLOT_MINUTES, pricePerHour });
      }
    }
  }
  return blocks;
}

/** Opening time without a price, for one court or (with `null`) by the general prices alone. */
export const priceGaps = (
  hours: readonly OpeningInterval[],
  rules: readonly PriceRule[],
  courtId: string | null,
): OpeningInterval[] =>
  priceBlocks(hours, rules, courtId)
    .filter((block) => block.pricePerHour === null)
    .map(({ weekday, start, end }) => ({ weekday, start, end }));

export function formatTime(minutes: number): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}
