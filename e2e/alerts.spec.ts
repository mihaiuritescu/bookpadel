import { expect } from '@playwright/test';
import { login, look, test } from './helpers.ts';

// Notifications reach the app through a live connection; here they are handed to its store, to see what a burst looks like.
test('a burst shows three alerts at once and the next one when a place is free', async ({ page }) => {
  await login(page, 'ioana@bookpadel.local');
  await page.goto('/clubs');
  await page.evaluate(() => {
    const pinia = (document.querySelector('#app') as any).__vue_app__.config.globalProperties.$pinia;
    const alerts = pinia._s.get('alerts');
    for (let i = 1; i <= 5; i++) {
      alerts.push({ id: `burst-${i}`, type: 'friend_request', isRead: false, createdAt: new Date().toISOString(), actor: { id: `u${i}`, name: `Prieten ${i}` } });
    }
  });
  // The leaving one stays in the page for a moment, so each is closed by its own text.
  const card = (n: number) => page.locator('.stack .card').filter({ hasText: `Prieten ${n}` });
  await expect(card(1)).toBeVisible();
  await expect(card(3)).toBeVisible();
  await expect(card(4)).toHaveCount(0);
  await look(page, 'alerts-stack');
  await card(2).getByRole('button', { name: 'Închide' }).click();
  await expect(card(4)).toBeVisible();
  await expect(card(5)).toHaveCount(0);
  await card(1).getByRole('button', { name: 'Închide' }).click();
  await card(3).getByRole('button', { name: 'Închide' }).click();
  await expect(card(5)).toBeVisible();
  await expect(page.locator('.stack .card')).toHaveCount(2);
  // The menu and the bell are not covered while they show.
  await expect(page.getByRole('button', { name: /Notificări/ })).toBeVisible();
});
