import { expect, type Page } from '@playwright/test';
import { login, test } from './helpers.ts';

const DELAY = 900;

/** Slows the API down and records every layout shift, also those right after a click. */
async function slowDown(page: Page) {
  await page.addInitScript(() => {
    const log: { value: number; nodes: string[] }[] = [];
    Object.assign(window, { shifts: log });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number; sources: { node?: Node }[] })[]) {
        const nodes = entry.sources.map(({ node }) => (node as Element)?.outerHTML?.slice(0, 90) ?? String(node?.textContent));
        log.push({ value: entry.value, nodes });
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.route(/\/api\/(?!uploads)/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, DELAY));
    await route.continue();
  });
}

async function expectStill(page: Page, what: string) {
  await page.waitForTimeout(150);
  const shifts = await page.evaluate(() => {
    const log = (window as unknown as { shifts: { value: number; nodes: string[] }[] }).shifts;
    return log.splice(0);
  });
  const total = shifts.reduce((sum, shift) => sum + shift.value, 0);
  // 0.1 is what Google calls good for a whole visit; this is per step.
  expect(total, `${what} moved: ${JSON.stringify(shifts, null, 1)}`).toBeLessThan(0.02);
}

const shot = (page: Page, name: string) =>
  page.screenshot({ path: `results/screens/${test.info().project.name}-loading-${name}.png` });

/** Where something is, to compare a placeholder with what replaces it: the browser does not count that as a shift. */
async function topOf(page: Page, selector: string) {
  const box = await page.locator(selector).first().boundingBox();
  return { top: box!.y, height: box!.height };
}
function expectSamePlace(before: { top: number; height: number }, after: { top: number; height: number }) {
  expect(Math.abs(before.top - after.top)).toBeLessThanOrEqual(4);
  expect(Math.abs(before.height - after.height)).toBeLessThanOrEqual(6);
}

/** Waits until the placeholders have faded in, looks at them, then waits until they are gone. */
async function seeSkeleton(page: Page, name: string) {
  await expect(page.locator('.skel').first()).toBeVisible();
  await page.waitForTimeout(450);
  await shot(page, name);
  await expect(page.locator('.skel')).toHaveCount(0);
}

test('clicking through days keeps everything in place', async ({ page }) => {
  await slowDown(page);
  await page.goto('/clubs');
  const searchTitle = await topOf(page, '[inert] .club h2');
  await seeSkeleton(page, 'search');
  expectSamePlace(searchTitle, await topOf(page, '.club h2'));
  await expectStill(page, 'search');

  await page.getByLabel('Tip de teren').selectOption('Dublu');
  await page.waitForTimeout(700);
  await expect(page.locator('.results')).toHaveAttribute('inert', '');
  await shot(page, 'search-again');
  await expect(page.locator('.results')).not.toHaveAttribute('inert', '');
  await expectStill(page, 'changing a filter');

  await page.getByRole('link', { name: 'Padel Demo București', exact: true }).click();
  const firstHour = await topOf(page, '[inert] .times > *');
  await seeSkeleton(page, 'club');
  expectSamePlace(firstHour, await topOf(page, '.times > *'));
  await expectStill(page, 'club page');

  const days = page.getByRole('group', { name: 'Ziua' }).getByRole('radio');
  const program = page.getByRole('heading', { name: 'Program' });
  const hour = page.getByRole('group', { name: 'Ora de început' }).locator('label').filter({ hasText: '18:30' });
  const places = async () => JSON.stringify([await program.boundingBox(), await hour.boundingBox()]);
  // Starts from a later day: late in the evening today has nothing free, and says so in more words.
  await days.nth(3).check({ force: true });
  await page.waitForTimeout(DELAY + 300);
  await expect(page.locator('.skel')).toHaveCount(0);
  const before = await places();
  for (const index of [4, 5, 6]) {
    await days.nth(index).check({ force: true });
    expect(await places()).toBe(before);
    await page.waitForTimeout(500);
    expect(await places()).toBe(before);
    if (index === 4) await shot(page, 'day');
    await expect(page.locator('.skel')).toHaveCount(0);
    expect(await places()).toBe(before);
  }
  await expectStill(page, 'changing the day');

  // A day that was already seen shows at once.
  await days.nth(5).check({ force: true });
  await expect(page.locator('.skel')).toHaveCount(0, { timeout: 200 });

  // Chosen courts stay while another day loads.
  await hour.click();
  await expect(page.getByText('Terenul 1', { exact: true })).toBeVisible();
  await page.waitForTimeout(700);
  await page.evaluate(() => (window as unknown as { shifts: unknown[] }).shifts.splice(0));
  // On a phone the booking sheet covers the page once a time is chosen, and tapping away from it clears the choice:
  // the days cannot be changed with a court chosen, so there is nothing more to see there.
  if (test.info().project.name === 'phone') return;
  await days.nth(7).check({ force: true });
  await page.waitForTimeout(500);
  await expect(page.getByText('Terenul 1', { exact: true })).toBeVisible();
  await shot(page, 'day-with-court');
  await expect(page.locator('.stale')).toHaveCount(0);
  await expectStill(page, 'changing the day with a court chosen');
});

test('player, club and admin pages load without moving', async ({ page }) => {
  test.setTimeout(90_000);
  await login(page, 'vlad@bookpadel.local');
  await slowDown(page);
  for (const path of ['/home', '/bookings', '/matches', '/friends', '/messages']) {
    await page.goto(path);
    // Never shows the logged-out header to someone who is logged in.
    await expect(page.locator('header')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Intră în cont' })).toHaveCount(0);
    await seeSkeleton(page, path.slice(1));
    await expectStill(page, path);
  }

  await page.unrouteAll({ behavior: 'wait' });
  await login(page, 'bucuresti@bookpadel.local');
  await slowDown(page);
  await page.goto('/club/calendar');
  await seeSkeleton(page, 'club-area');
  await page.getByRole('button', { name: 'Ziua următoare' }).click();
  await page.evaluate(() => (window as unknown as { shifts: unknown[] }).shifts.splice(0));
  await seeSkeleton(page, 'calendar');
  await expectStill(page, 'calendar');

  await page.goto('/club/payments');
  await seeSkeleton(page, 'club-payments');
  await expectStill(page, 'club payments');

  await page.unrouteAll({ behavior: 'wait' });
  await login(page, 'admin@bookpadel.local');
  await slowDown(page);
  await page.goto('/admin/clubs');
  await seeSkeleton(page, 'admin');
  await expectStill(page, 'admin list');
});

test('a booking opens in the same shape as its placeholder', async ({ page }) => {
  await login(page, 'stefan@bookpadel.local');
  const { clubs } = await (await page.request.get('/api/clubs?q=demo')).json();
  const date = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  const { courts } = await (await page.request.get(`/api/clubs/${clubs[0].id}/availability?date=${date}`)).json();
  const [free] = courts[0].starts;
  const { duration, price } = free.options[0];
  const data = { courtId: courts[0].courtId, date, start: free.start, duration, expectedPrice: price, payment: 'club' };
  const { booking } = await (await page.request.post('/api/bookings', { data })).json();

  await slowDown(page);
  // Shown with the longest date name there is, which needs two lines on phones, and as an open match.
  await page.route(`**/api/bookings/${booking.id}`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, DELAY));
    const response = await route.fetch();
    const json = await response.json();
    const open = { visibility: 'open', levelMin: 2.5, levelMax: 4.5 };
    await route.fulfill({ response, json: { ...json, booking: { ...json.booking, ...open, date: '2026-09-20' } } });
  });
  for (const [path, selector] of [['/bookings', '.row'], [`/bookings/${booking.id}`, '.ticket'], [`/bookings/${booking.id}`, 'dl'], ['/home', '.row']]) {
    await page.goto(path!);
    const before = await topOf(page, `[inert] ${selector}`);
    await seeSkeleton(page, path === '/home' ? 'home-booking' : 'booking');
    const after = await topOf(page, selector!);
    expect(Math.abs(before.top - after.top), `${path} ${selector}`).toBeLessThanOrEqual(4);
    await expectStill(page, path!);
  }
  // The longest state line stays on one line also on a narrow phone.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.route(`**/api/bookings/${booking.id}`, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    await route.fulfill({ response, json: { ...json, booking: { ...json.booking, visibility: 'open', levelMin: 2.5, levelMax: 4.5 } } });
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`/bookings/${booking.id}`);
  await expect(page.locator('.ticket p').first()).toContainText('Meci deschis · Nivel 2,5–4,5');
  expect((await page.locator('.ticket p').first().boundingBox())!.height).toBeLessThanOrEqual(26);
  // Cancelling makes the open page load the booking again: not through the route any more.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.request.post(`/api/bookings/${booking.id}/cancel`);
});

test('a failed load says so and can be repeated', async ({ page }) => {
  await page.route('**/api/clubs?*', (route) => route.abort());
  await page.goto('/clubs');
  await expect(page.getByText('Nu am putut încărca pagina.')).toBeVisible();
  await page.unrouteAll();
  await page.getByRole('button', { name: 'Încearcă din nou' }).click();
  await expect(page.getByRole('link', { name: 'Padel Demo București', exact: true })).toBeVisible();
});

test('the waiting list opens in the shape of its placeholder', async ({ page }) => {
  await login(page, 'ioana@bookpadel.local');
  await slowDown(page);
  const entry = { id: 'e1', clubId: 'c1', clubName: 'Padel Demo București', date: '2026-09-20', start: 1200, duration: 90, createdAt: new Date().toISOString(), notified: true };
  // Shown with the longest date name there is, which needs two lines on phones.
  await page.route('**/api/waitlist', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, DELAY));
    await route.fulfill({ json: { entries: [entry] } });
  });
  await page.goto('/bookings');
  await page.getByText('Așteptare', { exact: true }).click();
  const before = await topOf(page, '[inert] .row');
  await seeSkeleton(page, 'waitlist');
  expectSamePlace(before, await topOf(page, '.row'));
  await expectStill(page, 'waiting list');
});
