import { expect } from '@playwright/test';
import { look, test } from './helpers.ts';

const logIn = async (page: import('@playwright/test').Page) => {
  await page.getByLabel('Email').fill('ana@bookpadel.local');
  await page.getByLabel('Parolă', { exact: true }).fill('padel-demo-2026');
  await page.getByRole('button', { name: 'Intră în cont' }).click();
};

test('an unknown address says so and leads back', async ({ page }) => {
  await page.goto('/nu-exista/deloc');
  await expect(page.getByRole('heading', { name: 'Pagina nu există' })).toBeVisible();
  await look(page, 'not-found');
  await page.getByRole('link', { name: 'Înapoi la prima pagină' }).click();
  await expect(page).toHaveURL('/');
});

test('a visitor is asked to log in, then lands where they wanted to go', async ({ page }) => {
  await page.goto('/bookings?tab=past');
  await expect(page).toHaveURL(/\/login\?redirect=/);
  await logIn(page);
  await expect(page).toHaveURL('/bookings?tab=past');
});

test('logging in never leads to another website', async ({ page }) => {
  for (const target of ['//example.com/phishing', '/\\example.com', 'https://example.com']) {
    await page.context().clearCookies();
    await page.goto(`/login?redirect=${encodeURIComponent(target)}`);
    await logIn(page);
    await expect(page).toHaveURL('/home');
  }
});
