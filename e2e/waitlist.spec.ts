import { expect, type Page } from '@playwright/test';
import { login, look, MAILPIT, test } from './helpers.ts';

/** Both browser sizes use their own day, far from the days other tests book at the same club. */
const dayFor = (project: string) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bucharest' }).format(new Date(Date.now() + (project === 'phone' ? 13 : 12) * 86_400_000));
const START = 20 * 60;

/** Books the three courts of the demo club at 20:00, each for another player. */
async function fillClub(page: Page, date: string) {
  const { clubs } = await (await page.request.get('/api/clubs?q=demo')).json();
  const clubId: string = clubs[0].id;
  const booked: { email: string; id: string }[] = [];
  for (const [index, email] of ['ana@bookpadel.local', 'stefan@bookpadel.local', 'vlad@bookpadel.local'].entries()) {
    await login(page, email);
    // A test that failed half-way leaves its booking behind.
    const { bookings } = await (await page.request.get('/api/bookings?scope=upcoming')).json();
    for (const old of bookings.filter((item: { date: string; start: number }) => item.date === date && item.start === START)) {
      await page.request.post(`/api/bookings/${old.id}/cancel`);
    }
    const { courts } = await (await page.request.get(`/api/clubs/${clubId}/availability?date=${date}`)).json();
    const court = courts[index];
    const option = court.starts.find((entry: { start: number }) => entry.start === START).options.find((item: { duration: number }) => item.duration === 90);
    const response = await page.request.post('/api/bookings', {
      data: { courtId: court.courtId, date, start: START, duration: 90, expectedPrice: option.price, payment: 'club' },
    });
    expect(response.status()).toBe(201);
    booked.push({ email, id: (await response.json()).booking.id });
  }
  return { clubId, booked };
}

/** A test that failed half-way leaves its entry behind. */
async function stopWaiting(page: Page) {
  const { entries } = await (await page.request.get('/api/waitlist')).json();
  for (const { id } of entries) await page.request.delete(`/api/waitlist/${id}`);
}

async function cancelAll(page: Page, booked: { email: string; id: string }[]) {
  for (const { email, id } of booked) {
    await login(page, email);
    // Already cancelled by the test itself is not a problem.
    await page.request.post(`/api/bookings/${id}/cancel`);
  }
}

test('a player waits for a full time, is told when a court is free, and the club sees how many wait', async ({ page, browser, request }, info) => {
  test.setTimeout(150_000);
  const date = dayFor(info.project.name);
  const others = await (await browser.newContext()).newPage();
  const { clubId, booked } = await fillClub(others, date);
  // Mails of an earlier run must not look like this run's.
  await request.delete(`${MAILPIT}/api/v1/search`, { params: { query: 'to:"ioana@bookpadel.local" subject:"S-a eliberat un teren"' } });
  const timeUrl = `/clubs/${clubId}?date=${date}&start=${START}&duration=90`;

  try {
    await login(page, 'ioana@bookpadel.local');
    await stopWaiting(page);
    await page.goto(`/clubs/${clubId}?date=${date}`);
    // The full time is a tile with a bell, not a crossed-out one.
    const tile = page.getByRole('radio', { name: /20:00/ });
    await expect(tile).toBeEnabled();
    await expect(page.getByText(/Clopoțelul înseamnă/)).toBeVisible();
    await page.goto(timeUrl);
    await expect(page.getByRole('heading', { name: 'Listă de așteptare' })).toBeVisible();
    await expect(page.getByText(/Nu este ținut pentru tine/)).toBeVisible();
    await look(page, 'waitlist-join');
    await page.getByRole('button', { name: 'Anunță-mă când se eliberează un teren' }).click();
    await expect(page.getByText('Ești pe lista de așteptare.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Nu mai aștept' })).toBeVisible();

    // The list of the player has it, and a reload still shows it.
    await page.goto('/bookings');
    await page.getByText('Așteptare', { exact: true }).click();
    await expect(page.getByText('Aștepți această oră.')).toBeVisible();
    await expect(page.getByText('Padel Demo București')).toBeVisible();
    await look(page, 'waitlist-list');

    // The club only sees a number.
    await login(others, 'bucuresti@bookpadel.local');
    await others.goto(`/club/calendar?date=${date}`);
    await expect(others.getByText('Jucători care așteaptă un teren')).toBeVisible();
    await expect(others.getByText('1 jucător așteaptă')).toBeVisible();
    await expect(others.getByText('Ioana')).toBeHidden();
    await look(others, 'waitlist-calendar');

    // The player is looking at that time when a court is given back.
    await page.goto(timeUrl);
    await expect(page.getByRole('heading', { name: 'Listă de așteptare' })).toBeVisible();
    await login(others, 'ana@bookpadel.local');
    expect((await others.request.post(`/api/bookings/${booked[0]!.id}/cancel`)).status()).toBe(200);
    await expect(async () => {
      const query = encodeURIComponent('to:"ioana@bookpadel.local" subject:"S-a eliberat un teren"');
      const { messages } = await (await request.get(`${MAILPIT}/api/v1/search?query=${query}`)).json();
      expect(messages.length).toBeGreaterThan(0);
    }).toPass({ timeout: 45_000 });

    // The page says so by itself: an alert that waits for them, the tile and the courts.
    const alert = page.getByRole('alert').filter({ hasText: 'S-a eliberat un teren la Padel Demo București' });
    await expect(alert).toBeVisible();
    await expect(page.getByText('Un teren tocmai s-a eliberat la această oră.')).toBeVisible();
    await expect(page.getByText('Terenul 1', { exact: true })).toBeVisible();
    expect(await page.title()).toMatch(/^\(\d+\) /);
    await look(page, 'waitlist-alert');
    // It is still there after the time a fading one would take, and goes when they act on it.
    await page.waitForTimeout(16_000);
    await expect(alert).toBeVisible();
    await page.getByRole('link', { name: 'Rezervă', exact: true }).click();
    await expect(alert).toBeHidden();

    await page.goto('/bookings');
    await page.getByText('Așteptare', { exact: true }).click();
    await expect(page.getByText('S-a eliberat un teren', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: /Padel Demo București/ }).click();
    // The time has a court now, so it is a time to book.
    await expect(page.getByText('Terenul 1', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Rezervarea ta' })).toBeVisible();
    await look(page, 'waitlist-free');

    await page.goto('/bookings');
    await page.getByText('Așteptare', { exact: true }).click();
    await page.getByRole('button', { name: 'Nu mai aștept' }).click();
    await expect(page.getByText('Nu aștepți nicio oră.')).toBeVisible();
  } finally {
    await login(page, 'ioana@bookpadel.local');
    await stopWaiting(page);
    await cancelAll(others, booked);
  }
});
