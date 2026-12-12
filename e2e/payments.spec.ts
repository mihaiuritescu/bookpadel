import { expect, type Page } from '@playwright/test';
import { login, look, newEmail, register, test } from './helpers.ts';

const API_CLUB = '/api/clubs?q=Demo Bucure';

/** A free time at the demo club, a number of days from now. */
async function freeTime(page: Page, daysAhead: number) {
  const { clubs } = await (await page.request.get(API_CLUB)).json();
  const date = new Date(Date.now() + daysAhead * 86_400_000).toISOString().slice(0, 10);
  const { courts } = await (await page.request.get(`/api/clubs/${clubs[0].id}/availability?date=${date}`)).json();
  const free = courts[1].starts.at(0);
  return free && { clubId: clubs[0].id as string, courtId: courts[1].courtId as string, date, start: free.start as number, option: free.options[0] };
}
const choosePay = (page: Page, text: string) => page.getByText(text, { exact: true }).click();

test('a split booking is paid by each player, live, and returned when cancelled', async ({ page, browser }, info) => {
  test.setTimeout(120_000);
  await login(page, 'ana@bookpadel.local');
  const { clubId, courtId, date, start, option } = (await freeTime(page, info.project.name === 'phone' ? 13 : 12))!;
  await page.goto(`/clubs/${clubId}?date=${date}&start=${start}&duration=${option.duration}&court=${courtId}`);
  const share = `${(option.price / 400).toLocaleString('ro-RO')} lei`;
  await expect(page.getByText(/se ia automat de pe cardul cu care plătești acum/)).toBeVisible();
  await look(page, 'pay-choice');
  await page.getByRole('button', { name: `Continuă la plată · ${share}` }).click();

  await expect(page.getByRole('heading', { name: 'Plată simulată' })).toBeVisible();
  await choosePay(page, 'Banca refuză plata');
  await page.getByRole('button', { name: `Plătește ${share}` }).click();
  await expect(page.getByText('Plata nu a reușit.')).toBeVisible();
  await look(page, 'simulated-payment');
  await choosePay(page, 'Plata reușește');
  await page.getByRole('button', { name: `Plătește ${share}` }).click();
  await expect(page.getByText('Confirmată')).toBeVisible();
  await expect(page).toHaveURL(/\/bookings\/[^?]+$/);
  const url = page.url();

  await page.getByRole('button', { name: 'Invită jucători' }).click();
  await page.getByLabel('Caută după nume').fill('vlad dum');
  await page.getByRole('button', { name: 'Invită: Vlad Dumitru' }).click();
  await page.getByRole('button', { name: 'Gata' }).click();
  const context = await browser.newContext({ baseURL: 'http://localhost:5173', locale: 'ro-RO' });
  const vlad = await context.newPage();
  await login(vlad, 'vlad@bookpadel.local');
  await vlad.goto(url);
  await vlad.getByRole('button', { name: 'Acceptă' }).click();
  await expect(vlad.getByText(`Partea ta este ${share}`)).toBeVisible();
  await look(vlad, 'my-share');
  await vlad.getByRole('button', { name: `Plătește ${share}` }).click();
  await expect(vlad.getByRole('heading', { name: 'Plată simulată' })).toBeVisible();
  await vlad.getByRole('button', { name: `Plătește ${share}` }).click();
  await expect(vlad.getByText('Plata a fost primită.')).toBeVisible();
  await expect(vlad.getByText('Partea ta este')).toBeHidden();

  // Ana sees it without reloading.
  await expect(page.getByRole('link', { name: /Vlad Dumitru.*A plătit/ })).toBeVisible();
  await expect(page.getByText(`${(option.price / 200).toLocaleString('ro-RO')} lei plătiți din`)).toBeVisible();
  await look(page, 'split-organiser');
  await page.getByRole('button', { name: 'Anulează rezervarea' }).click();
  await expect(page.getByText('Toți cei care au plătit primesc banii înapoi.')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Anulează rezervarea' }).click();
  await expect(page.getByText(/se întorc pe card/)).toBeVisible();
  await expect(vlad.getByText('Organizatorul a anulat acest meci.')).toBeVisible();
  await vlad.getByRole('button', { name: /^Notificări/ }).click();
  await expect(vlad.getByText(`${share} se întorc pe cardul tău`).first()).toBeVisible();
  // Open notifications are read, also what the next test is waiting for.
  await context.close();
});

test('a court is kept while paying, and free again when the player gives up', async ({ page }, info) => {
  await login(page, 'stefan@bookpadel.local');
  const { clubId, courtId, date, start, option } = (await freeTime(page, info.project.name === 'phone' ? 13 : 12))!;
  const place = `/clubs/${clubId}?date=${date}&start=${start}&duration=${option.duration}&court=${courtId}`;
  await page.goto(`${place}&pay=full`);
  await page.getByRole('button', { name: /Continuă la plată/ }).click();
  await page.getByRole('link', { name: 'Înapoi fără să plătești' }).click();
  await expect(page.getByText(/Ținem terenul pentru tine încă \d:\d\d/)).toBeVisible();
  await look(page, 'pending');
  await page.getByRole('button', { name: 'Mergi la plată' }).click();
  await page.getByRole('link', { name: 'Înapoi fără să plătești' }).click();
  await page.getByRole('button', { name: 'Renunță la rezervare' }).click();
  await expect(page).toHaveURL(new RegExp(`/clubs/${clubId}`));
  expect(await freeTime(page, info.project.name === 'phone' ? 13 : 12)).toMatchObject({ start });
});

test('a card refused later stops new bookings until the rest is paid', async ({ page }) => {
  test.setTimeout(90_000);
  await login(page, 'ioana@bookpadel.local');
  // Less than 24 hours away: cancelling is no longer free, and the rest is due at once.
  const time = (await freeTime(page, 0)) ?? (await freeTime(page, 1))!;
  const { clubId, courtId, date, start, option } = time;
  const data = { courtId, date, start, duration: option.duration, expectedPrice: option.price, payment: 'split' };
  const { booking, checkoutUrl } = await (await page.request.post('/api/bookings', { data })).json();
  await page.goto(checkoutUrl);
  await choosePay(page, 'Plata reușește acum, dar cardul va fi refuzat mai târziu');
  await page.getByRole('button', { name: /^Plătește/ }).click();
  await expect(page.getByText('Confirmată')).toBeVisible();
  await page.getByRole('button', { name: 'Anulează rezervarea' }).click();
  await expect(page.getByText(/se ia acum de pe cardul tău/)).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Anulează rezervarea' }).click();
  await expect(page.getByText(/Mai sunt de plătit/)).toBeVisible();
  await look(page, 'overdue');

  await page.goto('/home');
  await expect(page.getByText('Ai o sumă neplătită pentru un meci.')).toBeVisible();
  const later = (await freeTime(page, 12))!;
  await page.goto(`/clubs/${clubId}?date=${later.date}&start=${later.start}&duration=${later.option.duration}&court=${courtId}`);
  await page.getByRole('link', { name: 'Plătește acum' }).click();
  await expect(page).toHaveURL(new RegExp(booking.id));
  await page.getByRole('button', { name: /^Plătește/ }).click();
  await expect(page.getByRole('heading', { name: 'Plată simulată' })).toBeVisible();
  await page.getByRole('button', { name: /^Plătește/ }).click();
  await expect(page.getByText('Plata a fost primită.')).toBeVisible();
  await page.goto('/home');
  await expect(page.getByRole('heading', { name: 'Următoarea rezervare' })).toBeVisible();
  await expect(page.getByText('Ai o sumă neplătită pentru un meci.')).toBeHidden();
});

test('a club turns on online payments and decides about paying at the club', async ({ page }) => {
  await register(page, newEmail(), 'Club');
  await expect(page.getByRole('heading', { name: 'Adaugă clubul tău' })).toBeVisible();
  const club = { name: 'Club cu plăți', description: '', county: 'B', city: 'București', address: 'Str. 1', phone: '0700 000 000', website: '', amenities: [] };
  await page.request.post('/api/club', { data: club });
  await page.goto('/club/payments');
  await expect(page.getByText('Este singura metodă de plată')).toBeVisible();
  await expect(page.getByLabel('Jucătorii pot rezerva și plăti la club')).toBeDisabled();
  await page.getByRole('button', { name: 'Activează plățile simulate' }).click();
  await expect(page.getByText('Jucătorii pot plăti online.')).toBeVisible();
  await page.getByLabel('Jucătorii pot rezerva și plăti la club').uncheck();
  await expect(page.getByText('Modificările au fost salvate.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Jucătorii pot rezerva și plăti la club')).not.toBeChecked();

  await login(page, 'bucuresti@bookpadel.local');
  await page.goto('/club/payments');
  await expect(page.getByText('Ana Ionescu').first()).toBeVisible();
  await expect(page.getByText(/returnați/).first()).toBeVisible();
  await look(page, 'club-payments');
});
