import { expect, type Page } from '@playwright/test';
import { login, test } from './helpers.ts';

const longDay = (date: string) =>
  new Intl.DateTimeFormat('ro', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(date));

const inBucharest = (moment: Date, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', hourCycle: 'h23', ...options }).format(moment);

/** Today in Bucharest, and the browser's clock set to 30 seconds before its midnight. */
async function justBeforeMidnight(page: Page) {
  const today = inBucharest(new Date(), {});
  const tomorrow = new Date(Date.parse(today) + 86_400_000).toISOString().slice(0, 10);
  // UTC+2 in winter, UTC+3 in summer.
  const midnight = ['+02:00', '+03:00']
    .map((offset) => new Date(`${tomorrow}T00:00:00${offset}`))
    .find((moment) => inBucharest(moment, { hour: '2-digit', minute: '2-digit' }) === '00:00')!;
  await page.clock.install({ time: new Date(midnight.getTime() - 30_000) });
  return { today, tomorrow };
}

test('the club calendar moves on to the new day at midnight', async ({ page }) => {
  await login(page, 'bucuresti@bookpadel.local');
  const { today, tomorrow } = await justBeforeMidnight(page);
  await page.goto('/club/calendar');
  await expect(page.getByRole('heading', { name: longDay(today) })).toBeVisible();
  await page.clock.runFor(90_000);
  await expect(page.getByRole('heading', { name: longDay(tomorrow) })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Azi' })).toBeDisabled();
  await expect(page).not.toHaveURL(/date=/);
});

test('booking starts from the new day after midnight', async ({ page }) => {
  await login(page, 'stefan@bookpadel.local');
  const { today, tomorrow } = await justBeforeMidnight(page);
  await page.goto('/clubs');
  await page.getByRole('link', { name: 'Padel Demo București', exact: true }).click();
  await expect(page.getByRole('radio', { name: longDay(today) })).toBeChecked();
  await page.clock.runFor(90_000);
  await expect(page.getByRole('radio', { name: longDay(tomorrow) })).toBeChecked();
  await expect(page.getByRole('radio', { name: longDay(today) })).toHaveCount(0);
});
