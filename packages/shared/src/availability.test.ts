import { describe, expect, it } from 'vitest';
import {
  addDays,
  daysBetween,
  freeOption,
  freeStarts,
  isFreeAt,
  waitableTimes,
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

describe('waiting for a time', () => {
  const schedule: BookableSchedule = {
    hours: WEEKDAYS.map((weekday) => ({ weekday, start: h(8), end: h(22) })),
    priceRules: [{ courtId: null, weekdays: [...WEEKDAYS], start: h(8), end: h(22), pricePerHour: 10_000 }],
    closures: [],
  };
  const now = new Date('2030-06-03T05:00:00Z');
  const date = '2030-06-05';
  const base = { schedule, durations: [60, 90], courtIds: ['a', 'b'], date, timezone: TZ, now };
  const free = (courtId: string, taken: string[]) =>
    freeStarts({ schedule, durations: [60, 90], courtId, date, timezone: TZ, now, taken: new Set(taken.map((time) => Date.parse(time))) });

  it('is a priced time where no court is free', () => {
    // 18:00 to 19:00 local is 15:00 to 16:00 UTC in summer.
    const busy = ['2030-06-05T15:00:00Z', '2030-06-05T15:30:00Z'];
    const full = waitableTimes({ ...base, free: [free('a', busy), free('b', busy)] });
    expect(full).toContainEqual({ start: h(18), duration: 60 });
    expect(full).toContainEqual({ start: h(17.5), duration: 60 });
    expect(full).toContainEqual({ start: h(18), duration: 90 });
    expect(full).not.toContainEqual({ start: h(19), duration: 60 });
    expect(full).not.toContainEqual({ start: h(16), duration: 60 });
  });

  it('is not offered where one court is free, or where nothing can be booked', () => {
    const busy = ['2030-06-05T15:00:00Z', '2030-06-05T15:30:00Z'];
    const onlyA = waitableTimes({ ...base, free: [free('a', busy), free('b', [])] });
    expect(onlyA).toEqual([]);
    const all = waitableTimes({ ...base, free: [free('a', []), free('b', [])] });
    expect(all).toEqual([]);
    expect(isFreeAt([free('a', busy), free('b', [])], { start: h(18), duration: 60 })).toBe(true);
    expect(isFreeAt([free('a', busy)], { start: h(18), duration: 60 })).toBe(false);
    // Closed, and already started, are not worth waiting for.
    const closed = waitableTimes({ ...base, free: [[], []] });
    expect(closed).not.toContainEqual({ start: h(3), duration: 60 });
    expect(closed).not.toContainEqual({ start: h(23), duration: 60 });
    expect(waitableTimes({ ...base, now: new Date('2030-06-05T15:10:00Z'), free: [[], []] })).not.toContainEqual({ start: h(18), duration: 60 });
  });
});

describe('one free time', () => {
  const schedule: BookableSchedule = {
    hours: WEEKDAYS.map((weekday) => ({ weekday, start: h(8), end: h(22) })),
    priceRules: [{ courtId: null, weekdays: [...WEEKDAYS], start: h(8), end: h(22), pricePerHour: 10_000 }],
    closures: [],
  };
  const durations = [60, 90, 120];
  const now = new Date('2030-06-05T09:10:00Z');

  /** Whatever `freeStarts` says for the whole day, `freeOption` says for each time on its own, also across a clock change. */
  it.each(['2030-06-05', '2030-03-31', '2030-10-27'])('agrees with the times of the day on %s', (date) => {
    // About a third of the half hours of the day are taken, in a fixed pattern.
    const taken = new Set<number>();
    for (let minute = 0; minute < h(26); minute += 30) {
      const moment = toMoment(date, minute, TZ);
      if (moment && (minute / 30) % 3 === 0) taken.add(moment.getTime());
    }
    const day = freeStarts({ schedule, durations, courtId: 'a', date, timezone: TZ, now, taken });
    for (let start = 0; start < h(24); start += 30) {
      for (const duration of durations) {
        const slots = slotMoments(date, start, duration, TZ);
        const option = freeOption({ schedule, courtId: 'a', date, start, duration, slots, now, taken });
        const listed = day.find((entry) => entry.start === start)?.options.find((item) => item.duration === duration) ?? null;
        expect(option).toEqual(listed);
      }
    }
  });
});
