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

test('the account menu and the notifications open the same way', async ({ page }, info) => {
  const isPhone = info.project.name === 'phone';
  await page.goto('/login');
  await logIn(page);
  await expect(page).toHaveURL('/home');

  const account = page.getByRole('button', { name: 'Meniul contului' });
  const bell = page.getByRole('button', { name: /^Notificări/ });
  const screen = page.viewportSize()!;
  // Both are the same kind of panel: a sheet from the bottom on phones, a frosted dropdown hanging from the button elsewhere.
  for (const [button, name] of [[account, 'Meniul contului'], [bell, 'Notificări']] as const) {
    await button.click();
    const panel = page.getByRole('dialog', { name, exact: true });
    await expect(panel).toBeVisible();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await page.waitForTimeout(800);
    await expect(panel).toBeVisible();
    const box = (await panel.boundingBox())!;
    if (isPhone) {
      expect(box.width).toBe(screen.width);
      expect(box.y + box.height).toBeGreaterThanOrEqual(screen.height - 1);
    } else {
      const anchor = (await button.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(anchor.y + anchor.height);
      expect(box.y).toBeLessThan(anchor.y + anchor.height + 24);
      expect(Math.abs(box.x + box.width - (anchor.x + anchor.width))).toBeLessThanOrEqual(24);
    }
    await look(page, name === 'Notificări' ? 'notifications' : 'account-menu');
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  }

  // Language and theme live in the account menu.
  await account.click();
  const menu = page.getByRole('dialog', { name: 'Meniul contului', exact: true });
  await expect(menu.getByRole('radio', { name: 'Română' })).toBeVisible();
  await expect(menu.getByRole('radio', { name: 'Întunecat' })).toBeVisible();
  await menu.getByRole('link', { name: 'Profil', exact: true }).click();
  await expect(page).toHaveURL('/profile');
  await expect(menu).toBeHidden();

  // Old links to the notifications page still lead somewhere.
  await page.goto('/notifications');
  await expect(page).toHaveURL('/home');
});
