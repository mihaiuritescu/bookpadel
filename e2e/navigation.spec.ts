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

test('the account menu is a sidebar on phones, and notifications open from the bell', async ({ page }, info) => {
  const isPhone = info.project.name === 'phone';
  await page.goto('/login');
  await logIn(page);
  await expect(page).toHaveURL('/home');

  await page.getByRole('button', { name: 'Meniul contului' }).click();
  const profile = page.getByRole('link', { name: 'Profil', exact: true });
  await expect(profile).toBeVisible();
  if (isPhone) {
    // A sidebar from the right edge, as tall as the screen, with the player's name on top.
    const sidebar = page.locator('.v-navigation-drawer');
    await expect(sidebar.getByText('Ana Ionescu')).toBeVisible();
    const screen = page.viewportSize()!;
    // Measured once it has finished sliding in.
    await expect.poll(async () => {
      const box = (await sidebar.boundingBox())!;
      return Math.round(box.x + box.width);
    }).toBe(screen.width);
    expect((await sidebar.boundingBox())!.height).toBeGreaterThanOrEqual(screen.height - 1);
    await expect(sidebar.getByRole('button', { name: 'Română' })).toBeVisible();
    await look(page, 'account-sidebar');
    // Closed, it stays in the page off-screen, so what counts is whether it is open.
    await page.keyboard.press('Escape');
    await expect(sidebar).not.toHaveClass(/v-navigation-drawer--active/);
    await page.getByRole('button', { name: 'Meniul contului' }).click();
    await expect(sidebar).toHaveClass(/v-navigation-drawer--active/);
    await expect(sidebar.getByRole('button', { name: 'Închide' })).toBeFocused();
    await profile.click();
    await expect(sidebar).not.toHaveClass(/v-navigation-drawer--active/);
  } else {
    await profile.click();
    await expect(profile).toBeHidden();
  }
  await expect(page).toHaveURL('/profile');

  await page.getByRole('button', { name: /^Notificări/ }).click();
  const heading = page.getByRole('heading', { name: 'Notificări', exact: true });
  await expect(heading).toBeVisible();
  // And it stays open, not just for a moment.
  await page.waitForTimeout(800);
  await expect(heading).toBeVisible();
  await expect(page.getByRole('button', { name: /^Notificări/ })).toHaveAttribute('aria-expanded', 'true');
  const panel = (await page.locator(isPhone ? '.v-dialog--fullscreen .v-overlay__content' : '.v-menu .v-overlay__content').boundingBox())!;
  const screen = page.viewportSize()!;
  if (isPhone) {
    // The whole screen, closed with its own button.
    expect(panel.width).toBe(screen.width);
    expect(panel.height).toBeGreaterThanOrEqual(screen.height - 1);
    await look(page, 'notifications');
    await page.getByRole('dialog', { name: 'Notificări' }).getByRole('button', { name: 'Închide' }).click();
  } else {
    // A dropdown hanging from the bell; the page stays where it was.
    const bell = (await page.getByRole('button', { name: /^Notificări/ }).boundingBox())!;
    expect(panel.width).toBeLessThanOrEqual(400);
    expect(panel.y).toBeGreaterThanOrEqual(bell.y + bell.height);
    expect(panel.y).toBeLessThan(bell.y + bell.height + 24);
    expect(Math.abs(panel.x + panel.width - (bell.x + bell.width))).toBeLessThanOrEqual(24);
    await expect(page).toHaveURL('/profile');
    await look(page, 'notifications');
    await page.keyboard.press('Escape');
  }
  await expect(heading).toBeHidden();

  // Old links to the notifications page still lead somewhere.
  await page.goto('/notifications');
  await expect(page).toHaveURL('/home');
});
