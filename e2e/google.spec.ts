import { expect } from '@playwright/test';
import { look, test } from './helpers.ts';

// The test environment has no Google keys: the button is there all the same, and says so.
test('the Google button is shown, and says when it is not set up', async ({ page }) => {
  await page.goto('/login');
  const button = page.getByRole('link', { name: 'Continuă cu Google' });
  await expect(button).toBeVisible();
  await button.click();
  await expect(page).toHaveURL(/\/login\?google=not_configured/);
  await expect(page.getByRole('alert').filter({ hasText: 'Google' })).toContainText('nu este încă configurată');
  await look(page, 'google-not-configured');
});

test('only players are offered Google when registering', async ({ page }) => {
  await page.goto('/register');
  await expect(page.getByRole('link', { name: 'Continuă cu Google' })).toBeVisible();
  await page.goto('/register?type=club');
  await expect(page.getByRole('link', { name: 'Continuă cu Google' })).toHaveCount(0);
});
