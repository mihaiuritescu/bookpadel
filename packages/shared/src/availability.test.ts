import { describe, expect, it } from 'vitest';
import {
  addDays,
  daysBetween,
  freeStarts,
  quoteBooking,
  slotMoments,
  toLocal,
  toMoment,
  weekdayOf,
  WEEKDAYS,
  type BookableSchedule,
} from './index.ts';

const TZ = 'Europe/Bucharest';
const h = (hours: number) => hours * 60;
const iso = (moment: Date | null) => moment?.toISOString() ?? null;

describe('dates', () => {
  it('knows weekdays and crosses months, years and leap days', () => {
    expect(weekdayOf('2026-12-12')).toBe(6);
    expect(weekdayOf('2026-12-13')).toBe(7);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(daysBetween('2027-03-27', '2027-03-29')).toBe(2);
  });
});

describe('time zones', () => {
  it('uses winter and summer time', () => {
    expect(iso(toMoment('2026-12-14', h(18), TZ))).toBe('2026-12-14T16:00:00.000Z');
    expect(iso(toMoment('2027-07-14', h(18), TZ))).toBe('2027-07-14T15:00:00.000Z');
    expect(iso(toMoment('2026-12-14', h(24.5), TZ))).toBe('2026-12-14T22:30:00.000Z');
  });
  it('goes back and forth', () => {
    for (const date of ['2026-12-14', '2027-03-28', '2027-10-31', '2027-07-01']) {
      for (const minute of [0, h(2.5), h(5), h(12), h(23.5)]) {
        expect(toLocal(toMoment(date, minute, TZ)!, TZ)).toEqual({ date, minute });
      }
    }
  });
  // In Romania clocks jump from 03:00 to 04:00 in March and back from 04:00 to 03:00 in October.
  it('has no moment for the skipped hour and takes the first of the repeated one', () => {
    expect(toMoment('2027-03-28', h(3.5), TZ)).toBeNull();
    expect(iso(toMoment('2027-03-28', h(4), TZ))).toBe('2027-03-28T01:00:00.000Z');
    expect(iso(toMoment('2027-10-31', h(3.5), TZ))).toBe('2027-10-31T00:30:00.000Z');
    expect(iso(toMoment('2027-10-31', h(4), TZ))).toBe('2027-10-31T02:00:00.000Z');
  });
  it('lists the half hours of a booking, but not across a clock change', () => {
    expect(slotMoments('2026-12-14', h(23.5), 60, TZ)?.map(iso)).toEqual([
      '2026-12-14T21:30:00.000Z',
      '2026-12-14T22:00:00.000Z',
    ]);
    expect(slotMoments('2027-03-28', h(2), 90, TZ)).toBeNull();
    expect(slotMoments('2027-10-31', h(3), 60, TZ)).toBeNull();
    expect(slotMoments('2027-10-31', h(4), 60, TZ)).toHaveLength(2);
  });
});

const price = (start: number, end: number, lei: number, courtId: string | null = null) => ({
  courtId, weekdays: [...WEEKDAYS], start: h(start), end: h(end), pricePerHour: lei * 100,
});
const schedule: BookableSchedule = {
  hours: [
    ...WEEKDAYS.map((weekday) => ({ weekday, start: h(8), end: h(24) })),
    // Saturday night continues until 02:00 on Sunday.
    { weekday: 7, start: 0, end: h(2) },
  ],
  priceRules: [price(0, 14, 100), price(14, 24, 160), price(8, 24, 90, 'single')],
  closures: [{ startDate: '2026-12-25', endDate: '2026-12-26' }],
};

describe('quoteBooking', () => {
  const quote = (date: string, start: number, duration: number, court = 'a') =>
    quoteBooking(schedule, court, date, h(start), duration);

  it('charges each part at its own price', () => {
    expect(quote('2026-12-14', 10, 90)).toBe(15_000);
    expect(quote('2026-12-14', 13, 120)).toBe(26_000);
    expect(quote('2026-12-14', 13.5, 90)).toBe(5_000 + 16_000);
    expect(quote('2026-12-14', 13, 120, 'single')).toBe(18_000);
  });
  it('stops at closing time and on closed days', () => {
    expect(quote('2026-12-14', 7.5, 60)).toBeNull();
    expect(quote('2026-12-14', 23, 60)).toBe(16_000);
    expect(quote('2026-12-14', 23.5, 60)).toBeNull();
    expect(quote('2026-12-25', 10, 60)).toBeNull();
    expect(quote('2026-12-27', 10, 60)).toBe(10_000);
  });
  it('continues past midnight when the next day is open', () => {
    expect(quote('2026-12-19', 23.5, 60)).toBe(8_000 + 5_000);
    expect(quote('2026-12-19', 23.5, 120)).toBe(8_000 + 15_000);
    // Saturday the 26th is a closed day.
    expect(quote('2026-12-26', 23.5, 60)).toBeNull();
  });
});

describe('freeStarts', () => {
  const find = (overrides: Partial<Parameters<typeof freeStarts>[0]> = {}) =>
    freeStarts({
      schedule, durations: [60, 90], courtId: 'a', date: '2026-12-14', timezone: TZ,
      now: new Date('2026-12-13T10:00:00Z'), taken: new Set(), ...overrides,
    });

  it('offers every half hour with the lengths that still fit', () => {
    const starts = find();
    expect(starts[0]).toEqual({ start: h(8), options: [{ duration: 60, price: 10_000 }, { duration: 90, price: 15_000 }] });
    expect(starts.at(-1)).toEqual({ start: h(23), options: [{ duration: 60, price: 16_000 }] });
    expect(starts).toHaveLength(31);
  });
  it('leaves out what is taken and what would run into it', () => {
    const taken = new Set([toMoment('2026-12-14', h(10), TZ)!.getTime(), toMoment('2026-12-14', h(10.5), TZ)!.getTime()]);
    const lengths = new Map(find({ taken }).map(({ start, options }) => [start / 60, options.map((o) => o.duration)]));
    expect(lengths.get(8.5)).toEqual([60, 90]);
    expect(lengths.get(9)).toEqual([60]);
    expect([9.5, 10, 10.5].filter((start) => lengths.has(start))).toEqual([]);
    expect(lengths.get(11)).toEqual([60, 90]);
  });
  it('never offers the past', () => {
    const now = toMoment('2026-12-14', h(18), TZ)!;
    expect(find({ now })[0]?.start).toBe(h(18.5));
    expect(find({ now: new Date('2026-12-15T10:00:00Z') })).toEqual([]);
  });
});
