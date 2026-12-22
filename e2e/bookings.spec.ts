import { expect, type Page } from '@playwright/test';
import { login, look, MAILPIT, test } from './helpers.ts';

const DEMO_CLUB = 'Padel Demo București';

/** Each browser size uses its own day, because both book the same club. */
const dayFor = (project: string, extra = 0) => {
  const date = new Date(Date.now() + ((project === 'phone' ? 6 : 3) + extra) * 86_400_000);
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bucharest' }).format(date);
};
const longDay = (date: string) =>
  new Intl.DateTimeFormat('ro-RO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(date));
const choose = (page: Page, text: string) => page.getByText(text, { exact: true }).click();

test('a visitor finds a court, logs in, books it, and the club sees and cancels it', async ({ page, browser, request }, info) => {
  test.setTimeout(120_000);
  const date = dayFor(info.project.name);

  await page.goto('/clubs');
  await page.getByLabel('Club sau localitate').fill('bucuresti');
  await page.getByLabel('Tip de teren').selectOption('Dublu');
  await page.getByLabel('Data').fill(date);
  await expect(page).toHaveURL(new RegExp(`q=bucuresti.*date=${date}`));
  await expect(page.getByText('2 terenuri duble, un teren simplu · de la 120 lei/h')).toBeVisible();
  await look(page, 'search');
  await page.getByRole('link', { name: DEMO_CLUB, exact: true }).click();

  await expect(page.getByRole('radio', { name: longDay(date) })).toBeChecked();
  await expect(page.getByText('Alege o oră')).toBeVisible();
  await choose(page, '19:00');
  await expect(page.getByText('Terenul 2')).toBeInViewport();
  await page.getByText('Terenul 2').click();
  const isWeekend = [0, 6].includes(new Date(date).getUTCDay());
  const price = isWeekend ? '240 lei' : '270 lei';
  await expect(page.getByText('Anulare gratuită până')).toBeVisible();
  await expect(page.getByText('Fiecare își plătește partea')).toBeVisible();
  await page.getByText('Plătesc la club').click();
  await expect(page).toHaveURL(/pay=club/);
  await look(page, 'club-page');

  // Someone else has the same time open before we book it.
  const rivalContext = await browser.newContext();
  const rival = await rivalContext.newPage();
  await login(rival, info.project.name === 'phone' ? 'vlad@bookpadel.local' : 'stefan@bookpadel.local');
  await rival.goto(page.url());
  const rivalButton = rival.getByRole('button', { name: `Rezervă · ${price}` });
  await expect(rivalButton).toBeVisible();

  await page.getByRole('link', { name: 'Intră în cont ca să rezervi' }).click();
  await page.getByLabel('Email').fill('ana@bookpadel.local');
  await page.getByLabel('Parolă', { exact: true }).fill('padel-demo-2026');
  await page.getByRole('button', { name: 'Intră în cont' }).click();
  await page.getByRole('button', { name: `Rezervă · ${price}` }).click();
  await expect(page.getByText('Terenul este rezervat.')).toBeVisible();
  await expect(page.getByRole('heading', { name: longDay(date) })).toBeVisible();
  await expect(page.getByText('19:00–20:30')).toBeVisible();
  await look(page, 'booking');
  const bookingUrl = page.url();

  await rivalButton.click();
  await expect(rival.getByText('Intervalul tocmai a fost rezervat.')).toBeVisible();
  await expect(rival.getByText('Terenul 2', { exact: true })).toBeHidden();
  await rivalContext.close();

  await page.goto('/home');
  await expect(page.getByText(`${DEMO_CLUB}, Terenul 2`).first()).toBeVisible();
  await look(page, 'home-player');

  await expect(async () => {
    const { messages } = await (await request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent('to:"ana@bookpadel.local" subject:"Rezervare confirmată"')}`)).json();
    expect(messages[0].Subject).toContain('19:00–20:30');
  }).toPass({ timeout: 10_000 });

  await login(page, 'bucuresti@bookpadel.local');
  await page.goto(`/club/calendar?date=${date}`);
  await expect(page.getByRole('button', { name: /Ana Ionescu/ })).toBeVisible();
  await page.getByRole('button', { name: 'Adaugă: Terenul 1, 10:00' }).click();
  await expect(page.getByLabel('Preț în lei')).toHaveValue(isWeekend ? '240' : '180');
  await page.getByRole('dialog').getByRole('button', { name: 'Salvează' }).click();
  await expect(page.getByText('Completează acest câmp.')).toBeVisible();
  await page.getByLabel('Numele clientului').fill('Dl. Georgescu');
  await look(page, 'calendar-add');
  await page.getByRole('dialog').getByRole('button', { name: 'Salvează' }).click();
  await expect(page.getByRole('button', { name: /Dl. Georgescu/ })).toBeVisible();
  await page.getByRole('button', { name: 'Adaugă: Terenul 3, 12:00' }).click();
  await page.getByRole('dialog').getByText('Blocare').click();
  await page.getByLabel('Notă').fill('Schimbăm plasa');
  await page.getByRole('dialog').getByRole('button', { name: 'Salvează' }).click();
  await expect(page.getByRole('button', { name: /Blocat/ })).toBeVisible();
  await look(page, 'calendar');

  await page.getByRole('button', { name: /Ana Ionescu/ }).click();
  await page.getByLabel('Motivul').fill('Teren inundat');
  await page.getByRole('button', { name: 'Anulează rezervarea' }).click();
  await expect(page.getByRole('button', { name: /Ana Ionescu/ })).toBeHidden();
  // Leaves the day empty, so the test can run again.
  for (const [entry, button] of [[/Dl. Georgescu/, 'Anulează rezervarea'], [/Blocat/, 'Șterge blocarea']] as const) {
    await page.getByRole('button', { name: entry }).click();
    await page.getByRole('button', { name: button }).click();
    await expect(page.getByRole('button', { name: entry })).toBeHidden();
  }

  await login(page, 'ana@bookpadel.local');
  await page.goto(bookingUrl);
  await expect(page.getByText('Clubul a anulat această rezervare.')).toBeVisible();
  await expect(page.getByText('Motiv: Teren inundat')).toBeVisible();
  await look(page, 'booking-cancelled');
});

test('a player cancels and the time is free again', async ({ page }, info) => {
  await login(page, 'ioana@bookpadel.local');
  const date = dayFor(info.project.name, 1);
  await page.goto('/clubs');
  await page.getByRole('link', { name: DEMO_CLUB, exact: true }).click();
  await page.getByRole('radio', { name: longDay(date) }).check({ force: true });
  await choose(page, '2h');
  await choose(page, '08:00');
  await page.getByText('Terenul 3').click();
  await page.getByText('Plătesc la club').click();
  await page.getByRole('button', { name: 'Rezervă · 180 lei' }).click();
  await expect(page.getByText('08:00–10:00')).toBeVisible();

  await page.getByRole('link', { name: 'Toate rezervările' }).click();
  await look(page, 'bookings');
  await page.getByRole('link', { name: /08:00–10:00/ }).first().click();
  await page.getByRole('button', { name: 'Anulează rezervarea' }).click();
  await expect(page.getByText('Anularea este gratuită.')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Anulează rezervarea' }).click();
  await expect(page.getByText('Ai anulat această rezervare.')).toBeVisible();
  await page.goto('/bookings');
  // Ioana is in other, demo matches, so the list is not empty: only this booking is gone.
  await expect(page.getByRole('link', { name: /08:00–10:00/ })).toBeHidden();
  await choose(page, 'Istoric');
  await expect(page.getByText('Anulată').first()).toBeVisible();

  await page.goto('/club/calendar');
  await expect(page).toHaveURL('/home');
});
