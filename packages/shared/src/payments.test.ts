import { describe, expect, it } from 'vitest';
import { organiserShareOf, paymentDueAt, paymentOptions, shareOf } from './index.ts';

describe('shares', () => {
  it.each([
    [26_000, 4, 6_500, 6_500],
    [14_250, 4, 3_562, 3_564],
    [9_050, 2, 4_525, 4_525],
    [10_001, 4, 2_500, 2_501],
  ])('%d bani between %d', (price, capacity, share, organiser) => {
    expect([shareOf(price, capacity), organiserShareOf(price, capacity)]).toEqual([share, organiser]);
    expect(organiser + share * (capacity - 1)).toBe(price);
  });
});

describe('ways to pay', () => {
  const options = (price: number, online = true, atClub = true, capacity = 4) =>
    paymentOptions({ price, capacity, online, atClub });
  it('depend on what the club accepts and on the smallest online payment', () => {
    expect(options(16_000)).toEqual(['split', 'full', 'club']);
    expect(options(16_000, true, false)).toEqual(['split', 'full']);
    expect(options(16_000, false)).toEqual(['club']);
    expect(options(16_000, false, false)).toEqual([]);
    expect(options(799)).toEqual(['full', 'club']);
    expect(options(800)).toEqual(['split', 'full', 'club']);
    expect(options(150)).toEqual(['club']);
  });
});

it('is due at the free-cancellation deadline, or at the start when that has passed', () => {
  const [deadline, start] = [new Date('2026-12-14T16:00Z'), new Date('2026-12-15T16:00Z')];
  expect(paymentDueAt(deadline, start, new Date('2026-12-10T00:00Z'))).toBe(deadline);
  expect(paymentDueAt(deadline, start, new Date('2026-12-14T16:00Z'))).toBe(start);
});
