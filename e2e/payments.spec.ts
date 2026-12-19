import { readFile } from 'node:fs/promises';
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
  await expect(page.getByRole('main').getByText(/se întorc pe card/)).toBeVisible();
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

  // For the cash register: this month by day, and the same as a file for Excel.
  await expect(page.getByRole('heading', { name: 'Pentru casa de marcat' })).toBeVisible();
  await expect(page.getByText('În toată perioada').or(page.getByText('Nicio plată online în această perioadă.'))).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Descarcă CSV' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^incasari-\d{4}-\d{2}-01-\d{4}-\d{2}-\d{2}\.csv$/);
  const text = await readFile((await file.path())!, 'utf8');
  expect(text.split('\r\n')[0]).toBe('\uFEFF"Data";"Ora";"Tip";"Jucător";"Suma (lei)";"Factură cerută";"Meciul";"Terenul";"Referință Stripe"');
  await page.getByLabel('De la').fill('2026-01-01');
  await page.getByLabel('Până la').fill('2026-12-31');
  await expect(page.getByRole('alert').filter({ hasText: 'cel mult 92 de zile' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Descarcă CSV' })).toHaveClass(/v-btn--disabled/);
});

test('tapping twice opens one payment page, and done is only said once it is recorded', async ({ page }, info) => {
  test.setTimeout(90_000);
  await register(page, newEmail());
  await expect(page).toHaveURL(/welcome/);
  const { clubId, courtId, date, start, option } = (await freeTime(page, info.project.name === 'phone' ? 10 : 9))!;
  await page.goto(`/clubs/${clubId}?date=${date}&start=${start}&duration=${option.duration}&court=${courtId}`);

  let creations = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/bookings') creations++;
  });
  // The payment page is slow to load, and the old one stays on the screen meanwhile.
  await page.route(/\/simulated-payment\//, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.continue();
  });
  const button = page.getByRole('button', { name: /Continuă la plată/ });
  await expect(button).toBeEnabled();
  // An impatient thumb, until the page is gone. Playwright itself would wait for the next page before tapping again.
  await button.evaluate((element: HTMLButtonElement) => {
    element.addEventListener('click', () => setInterval(() => element.click(), 150), { once: true });
  });
  await button.click();
  await expect(page.getByRole('heading', { name: 'Plată simulată' })).toBeVisible();
  expect(creations).toBe(1);

  await page.getByRole('button', { name: /^Plătește/ }).click();
  await expect(page.getByText('Plata a fost primită.')).toBeVisible();

  await expect(page).toHaveURL(/\/bookings\/[^?]+$/);
  const id = new URL(page.url()).pathname.split('/').at(-1)!;
  // The organiser's rest, for a match that is confirmed already: the provider takes a moment to say it is paid.
  await page.getByRole('button', { name: /Plătește restul acum/ }).click();
  await expect(page.getByRole('heading', { name: 'Plată simulată' })).toBeVisible();
  let answers = 0;
  await page.route(/\/refresh-payment/, async (route) => {
    if (++answers > 2) return route.continue();
    const match = await (await page.request.get(`/api/bookings/${id}`)).json();
    await route.fulfill({ json: { ...match, payment: { status: 'pending', amount: 1 } } });
  });
  await page.getByRole('button', { name: /^Plătește/ }).click();
  await expect(page.getByText('Verificăm plata…').last()).toBeVisible();
  await expect(page.getByText('Plata a fost primită.')).toBeHidden();
  await expect(page.getByRole('button', { name: /Plătește restul acum/ })).toBeHidden();
  await look(page, 'payment-checking');
  await expect(page.getByText('Plata a fost primită.')).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/bookings\/[^?]+$/);
  await page.request.post(`/api/bookings/${id}/cancel`);
});

test('a pay button works again after coming back with Back, or when the browser kept the page', async ({ page }, info) => {
  await register(page, newEmail());
  await expect(page).toHaveURL(/welcome/);
  const { clubId, courtId, date, start, option } = (await freeTime(page, info.project.name === 'phone' ? 8 : 7))!;
  await page.goto(`/clubs/${clubId}?date=${date}&start=${start}&duration=${option.duration}&court=${courtId}&pay=full`);
  await page.getByRole('button', { name: /Continuă la plată/ }).click();
  await page.getByRole('link', { name: 'Înapoi fără să plătești' }).click();
  const toCheckout = page.locator('button', { hasText: 'Mergi la plată' });
  await toCheckout.click();
  await expect(page.getByRole('heading', { name: 'Plată simulată' })).toBeVisible();
  await page.goBack();
  await expect(toCheckout).toBeEnabled();
  await expect(toCheckout).not.toHaveClass(/v-btn--loading/);

  // A page that is kept comes back as it was left, with only this event.
  await page.route(/\/simulated-payment\//, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.abort('aborted').catch(() => {});
  });
  await toCheckout.click({ noWaitAfter: true });
  await expect(toCheckout).toHaveClass(/v-btn--loading/);
  await page.waitForTimeout(800);
  await expect(toCheckout).toHaveClass(/v-btn--loading/);
  // The same event ends a first load, for example after slow photos, and is no reason to stop waiting.
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false }));
  });
  await page.waitForTimeout(100);
  await expect(toCheckout).toHaveClass(/v-btn--loading/);
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  await expect(toCheckout).not.toHaveClass(/v-btn--loading/);
  await page.waitForTimeout(3000);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.getByRole('button', { name: 'Renunță la rezervare' }).click();
  await expect(page).toHaveURL(new RegExp(`/clubs/${clubId}`));
});
