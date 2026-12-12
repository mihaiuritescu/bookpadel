import { addDays, DEFAULT_TIMEZONE, todayIn, WEEKDAYS } from '@bookpadel/shared';
import { eq } from 'drizzle-orm';
import { clubs } from '../src/db/schema.ts';
import type { TestApp } from './helpers.ts';

export const h = (hours: number) => hours * 60;
export const today = todayIn(DEFAULT_TIMEZONE);
export const day = addDays(today, 5);
const everyDay = [...WEEKDAYS];
let counter = 0;

/** An approved club, open 08:00-24:00, 100 lei until 14:00 and 160 after. */
export async function createClub(t: TestApp, overrides: Record<string, unknown> = {}, online = false) {
  const owner = await t.register({ accountType: 'club' });
  // Ends in a letter, so that no name is the beginning of another.
  const name = `Club ${Date.now().toString(36)}x${++counter}x`;
  const profile = {
    name, description: '', county: 'CJ', city: 'Cluj-Napoca', address: 'Str. Exemplu 1', phone: '0700 000 000', website: '', amenities: [], ...overrides,
  };
  await owner.send('POST', '/api/club', profile);
  const court = { name: 'Terenul 1', type: 'double', environment: 'indoor', isActive: true };
  await owner.send('POST', '/api/club/courts', court);
  await owner.send('POST', '/api/club/courts', { ...court, name: 'Mic', type: 'single' });
  await owner.send('PUT', '/api/club/hours', { hours: everyDay.map((weekday) => ({ weekday, start: h(8), end: h(24) })) });
  const rule = { courtId: null, weekdays: everyDay };
  const saved = await owner.send('PUT', '/api/club/prices', {
    rules: [
      { ...rule, start: h(8), end: h(14), pricePerHour: 10_000 },
      { ...rule, start: h(14), end: h(24), pricePerHour: 16_000 },
    ],
  });
  const club = saved.json().club;
  await t.db.update(clubs).set({ status: 'approved' }).where(eq(clubs.id, club.id));
  if (online) {
    await owner.send('POST', '/api/club/payments/connect');
    await owner.send('POST', '/api/club/payments/refresh');
  }
  return { ...owner, name: profile.name as string, clubId: club.id as string, courtId: club.courts[0].id as string, smallCourtId: club.courts[1].id as string };
}

/** The body of a 90 minute booking. */
export const at = (courtId: string, start: number, overrides: Record<string, unknown> = {}) => ({
  courtId, date: day, start: h(start), duration: 90, payment: 'club', expectedPrice: start < 13 ? 15_000 : 24_000, ...overrides,
});
