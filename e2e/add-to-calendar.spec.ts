import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import { look, newEmail, register, test } from './helpers.ts';

const DEMO_CLUB = 'Padel Demo București';
/** 2026-12-12T16:30:00.000Z → 20261212T163000Z */
const stamp = (time: string | number) => new Date(time).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

test('a booking goes into Google Calendar or any calendar app', async ({ page }, info) => {
  await register(page, newEmail());
  await page.getByRole('link', { name: 'Completez mai târziu' }).click();

  // Booked through the API; the pages for that have their own test. Each browser size uses its own day.
  const { clubs } = await (await page.request.get('/api/clubs?q=Demo Bucure')).json();
  const days = info.project.name === 'phone' ? 12 : 11;
  const date = new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const { courts } = await (await page.request.get(`/api/clubs/${clubs[0].id}/availability?date=${date}`)).json();
  const { start, options } = courts[0].starts.at(-2);
  const data = { courtId: courts[0].courtId, date, start, duration: options[0].duration, expectedPrice: options[0].price, payment: 'club' };
  const { booking } = await (await page.request.post('/api/bookings', { data })).json();
  const end = Date.parse(booking.startsAt) + booking.duration * 60_000;

  try {
    await page.goto(`/bookings/${booking.id}`);
    await page.getByRole('button', { name: 'Adaugă în calendar' }).click();
    const google = page.locator('a', { hasText: 'Google Calendar' });
    await expect(google).toBeVisible();
    await look(page, 'add-to-calendar');
    const url = new URL((await google.getAttribute('href'))!);
    expect(url.host).toBe('calendar.google.com');
    expect(url.searchParams.get('text')).toBe(`Padel la ${DEMO_CLUB}`);
    expect(url.searchParams.get('dates')).toBe(`${stamp(booking.startsAt)}/${stamp(end)}`);
    expect(url.searchParams.get('details')).toContain(`/bookings/${booking.id}`);

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByText('Apple, Outlook sau alt calendar').click(),
    ]);
    expect(download.suggestedFilename()).toBe(`bookpadel-${date}.ics`);
    const ics = await readFile((await download.path())!, 'utf8');
    const lines = ics.split('\r\n');
    expect(lines).toContain(`UID:${booking.id}@bookpadel`);
    expect(lines).toContain(`DTSTART:${stamp(booking.startsAt)}`);
    expect(lines).toContain(`DTEND:${stamp(end)}`);
    expect(lines).toContain(`SUMMARY:Padel la ${DEMO_CLUB}`);

    // Nothing to add once it is cancelled.
    await page.request.post(`/api/bookings/${booking.id}/cancel`);
    await page.reload();
    await expect(page.getByText('Ai anulat această rezervare.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Adaugă în calendar' })).toHaveCount(0);
  } finally {
    await page.request.post(`/api/bookings/${booking.id}/cancel`);
  }
});
