import { expect } from '@playwright/test';
import { look, newEmail, register, test } from './helpers.ts';

const DEMO_CLUB = 'Padel Demo București';
const heart = (club: string) => ({ name: `Club favorit: ${club}` });

test('a player keeps favourite clubs and finds only them', async ({ page }) => {
  // Visitors have no favourites, so they see no hearts.
  await page.goto('/clubs?q=Demo Bucure');
  await expect(page.getByRole('link', { name: DEMO_CLUB, exact: true })).toBeVisible();
  await expect(page.getByRole('button', heart(DEMO_CLUB))).toHaveCount(0);
  await expect(page.getByLabel('Doar cluburile favorite')).toHaveCount(0);

  await register(page, newEmail());
  await page.getByRole('link', { name: 'Completez mai târziu' }).click();
  await page.goto('/clubs?q=Demo Bucure');
  const searchHeart = page.getByRole('button', heart(DEMO_CLUB));
  await expect(searchHeart).toHaveAttribute('aria-pressed', 'false');
  await searchHeart.click();
  await expect(page.getByText(`${DEMO_CLUB} a fost adăugat la favorite.`)).toBeVisible();
  await expect(searchHeart).toHaveAttribute('aria-pressed', 'true');

  await page.goto('/clubs');
  await page.getByLabel('Doar cluburile favorite').check();
  await expect(page).toHaveURL(/favourites=1/);
  await expect(page.locator('.results > li')).toHaveCount(1);
  await expect(page.getByRole('link', { name: DEMO_CLUB, exact: true })).toBeVisible();
  await look(page, 'favourites');

  // The choice is in the address and on the server, so it survives a reload.
  await page.reload();
  await expect(page.getByLabel('Doar cluburile favorite')).toBeChecked();
  await expect(page.locator('.results > li')).toHaveCount(1);

  await page.getByRole('link', { name: DEMO_CLUB, exact: true }).click();
  const pageHeart = page.getByRole('button', heart(DEMO_CLUB));
  await expect(pageHeart).toHaveAttribute('aria-pressed', 'true');
  await pageHeart.click();
  await expect(page.getByText(`${DEMO_CLUB} a fost scos de la favorite.`)).toBeVisible();
  await expect(pageHeart).toHaveAttribute('aria-pressed', 'false');

  await page.goto('/home');
  await page.getByRole('link', { name: 'Cluburi favorite' }).click();
  await expect(page).toHaveURL(/\/clubs\?favourites=1/);
  await expect(page.getByText('Nu ai niciun club favorit care să se potrivească.')).toBeVisible();
  await look(page, 'favourites-empty');
});
