import { expect } from '@playwright/test';
import { test } from './helpers.ts';

// The club list loads the next 20 when its end comes near the screen. Fake pages: the real data has fewer clubs than that.
const club = (n: number) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  name: `Club ${String(n).padStart(2, '0')}`,
  city: 'Cluj-Napoca',
  county: 'CJ',
  coverUrl: null,
  courts: { single: 1, double: 1 },
  priceFrom: 9000,
  starts: [1080, 1110],
  isFavourite: false,
});

test('the next clubs load when the end of the list comes near, with no button', async ({ page }) => {
  const asked: string[] = [];
  await page.route('**/api/clubs?*', async (route) => {
    const url = new URL(route.request().url());
    const number = Number(url.searchParams.get('page') ?? 1);
    asked.push(String(number));
    const first = (number - 1) * 20;
    const count = number < 3 ? 20 : 5;
    await route.fulfill({ json: { date: url.searchParams.get('date'), clubs: Array.from({ length: count }, (_, i) => club(first + i + 1)), hasMore: number < 3 } });
  });
  await page.goto('/clubs');
  await expect(page.getByRole('link', { name: 'Club 01', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /mai multe/ })).toHaveCount(0);
  // Page 2 is only asked for when the end of page 1 is near: not at once, with the end far below.
  expect(asked).toEqual(['1']);
  await page.mouse.wheel(0, 100_000);
  await expect(page.getByRole('link', { name: 'Club 21', exact: true })).toBeAttached();
  await page.mouse.wheel(0, 100_000);
  await expect(page.getByRole('link', { name: 'Club 45', exact: true })).toBeAttached();
  await page.mouse.wheel(0, 100_000);
  await page.waitForTimeout(800);
  expect(asked).toEqual(['1', '2', '3']);
  expect(await page.getByRole('link', { name: /^Club \d\d$/ }).count()).toBe(45);
});
