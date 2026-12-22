import { describe, expect, it } from 'vitest';
import {
  clubLocationSchema,
  clubProfileSchema,
  closureSchema,
  hourlyPriceAt,
  missingSetup,
  openingHoursSchema,
  priceBlocks,
  priceGaps,
  pricesSchema,
  type PriceRule,
} from './index.ts';

const h = (hours: number) => hours * 60;
const rule = (start: number, end: number, lei: number, extra: Partial<PriceRule> = {}): PriceRule => ({
  courtId: null,
  weekdays: [1, 2, 3, 4, 5],
  start: h(start),
  end: h(end),
  pricePerHour: lei * 100,
  ...extra,
});
const messages = (result: { error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  result.error?.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);

describe('prices', () => {
  const rules = [rule(8, 14, 100), rule(14, 22, 160), rule(18, 22, 120, { courtId: 'single' })];

  it('changes exactly at the boundary', () => {
    expect(hourlyPriceAt(rules, null, 1, h(13.5))).toBe(10_000);
    expect(hourlyPriceAt(rules, null, 1, h(14))).toBe(16_000);
    expect(hourlyPriceAt(rules, null, 1, h(22))).toBeNull();
    expect(hourlyPriceAt(rules, null, 6, h(10))).toBeNull();
  });

  it("uses a court's own price where it has one and the general price elsewhere", () => {
    expect(hourlyPriceAt(rules, 'single', 1, h(17.5))).toBe(16_000);
    expect(hourlyPriceAt(rules, 'single', 1, h(18))).toBe(12_000);
    expect(hourlyPriceAt(rules, 'other', 1, h(18))).toBe(16_000);
  });

  it('splits the day into blocks and finds the time without a price', () => {
    const hours = [{ weekday: 1, start: h(7), end: h(15) }];
    expect(priceBlocks(hours, rules, null)).toEqual([
      { weekday: 1, start: h(7), end: h(8), pricePerHour: null },
      { weekday: 1, start: h(8), end: h(14), pricePerHour: 10_000 },
      { weekday: 1, start: h(14), end: h(15), pricePerHour: 16_000 },
    ]);
    expect(priceGaps(hours, rules, null)).toEqual([{ weekday: 1, start: h(7), end: h(8) }]);
  });

  it('does not join blocks across a break or across days', () => {
    const hours = [
      { weekday: 2, start: 0, end: h(10) },
      { weekday: 1, start: h(12), end: h(24) },
      { weekday: 1, start: h(8), end: h(11) },
    ];
    expect(priceGaps(hours, [], null)).toEqual([
      { weekday: 1, start: h(8), end: h(11) },
      { weekday: 1, start: h(12), end: h(24) },
      { weekday: 2, start: 0, end: h(10) },
    ]);
  });

  it('rejects two prices for the same time, but lets a court have its own', () => {
    expect(pricesSchema.safeParse({ rules }).success).toBe(true);
    expect(messages(pricesSchema.safeParse({ rules: [...rules, rule(13, 15, 90, { weekdays: [5, 6] })] }))).toEqual([
      'rules.3: time_overlap',
    ]);
    expect(pricesSchema.safeParse({ rules: [...rules, rule(13, 15, 90, { weekdays: [6] })] }).success).toBe(true);
  });

  it.each([0, 0.5, 99.5, 2001, Number.NaN])('rejects %d lei', (lei) => {
    expect(pricesSchema.safeParse({ rules: [rule(8, 14, lei)] }).success).toBe(false);
  });
});

describe('opening hours', () => {
  const parse = (...hours: [number, number, number][]) =>
    openingHoursSchema.safeParse({ hours: hours.map(([weekday, start, end]) => ({ weekday, start: h(start), end: h(end) })) });

  it('allows breaks, back-to-back intervals and midnight', () => {
    expect(parse([1, 8, 12], [1, 12, 14], [1, 16, 24], [2, 0, 24]).success).toBe(true);
  });
  it('points at the row that is wrong', () => {
    expect(messages(parse([1, 8, 12], [2, 8, 12], [1, 11, 13]))).toEqual(['hours.2: time_overlap']);
    expect(messages(parse([1, 12, 12]))).toEqual(['hours.0: time_order']);
  });
  it('rejects times off the half-hour and outside the day', () => {
    expect(parse([1, 8.25, 12]).success).toBe(false);
    expect(parse([1, 8, 25]).success).toBe(false);
    expect(parse([8, 8, 12]).success).toBe(false);
  });
});

describe('missingSetup', () => {
  const court = { id: 'a', name: '1', type: 'double', environment: 'indoor', isActive: true } as const;
  const hours = [{ weekday: 1, start: h(8), end: h(22) }];

  it('lists everything for a new club', () => {
    expect(missingSetup({ courts: [], hours: [], priceRules: [] })).toEqual(['courts', 'hours', 'prices']);
  });
  it('is ready when every active court has a price for all opening time', () => {
    const priceRules = [rule(8, 22, 100, { courtId: 'a' })];
    expect(missingSetup({ courts: [court], hours, priceRules })).toEqual([]);
    const second = { ...court, id: 'b' };
    expect(missingSetup({ courts: [court, second], hours, priceRules })).toEqual(['prices']);
    expect(missingSetup({ courts: [court, { ...second, isActive: false }], hours, priceRules })).toEqual([]);
  });
});

describe('club profile', () => {
  const profile = {
    name: 'Padel Nord', description: ' ', county: 'B', city: 'București', address: 'Str. Exemplu 1',
    phone: '+40 722 000 000', website: '', amenities: ['parking'],
  };
  it('turns empty optional fields into null', () => {
    expect(clubProfileSchema.parse(profile)).toMatchObject({ description: null, website: null });
  });
  it('completes web addresses', () => {
    expect(clubProfileSchema.parse({ ...profile, website: 'padelnord.ro' }).website).toBe('https://padelnord.ro');
  });
  it.each(['javascript:alert(1)', 'https://', 'ftp://padel.ro', 'nu am'])('rejects %s as a website', (website) => {
    expect(clubProfileSchema.safeParse({ ...profile, website }).success).toBe(false);
  });
});

it('rejects closures that end before they start, and dates that do not exist', () => {
  const parse = (startDate: string, endDate: string) => closureSchema.safeParse({ startDate, endDate, reason: '' });
  expect(parse('2026-12-24', '2026-12-26').success).toBe(true);
  expect(messages(parse('2026-12-26', '2026-12-24'))).toEqual(['endDate: date_order']);
  expect(parse('2026-02-30', '2026-03-01').success).toBe(false);
});

describe('clubLocationSchema', () => {
  it('takes a pin in Romania, or none', () => {
    expect(clubLocationSchema.safeParse({ location: { lat: 45.64, lng: 25.59 } }).success).toBe(true);
    expect(clubLocationSchema.safeParse({ location: null }).success).toBe(true);
  });
  it('refuses a pin outside Romania', () => {
    expect(clubLocationSchema.safeParse({ location: { lat: 48.85, lng: 2.35 } }).success).toBe(false);
    expect(clubLocationSchema.safeParse({ location: { lat: 45.64 } }).success).toBe(false);
  });
});
