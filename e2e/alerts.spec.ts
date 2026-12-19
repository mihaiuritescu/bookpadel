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

test('a new message from the same chat changes its card in place, without another one coming and going', async ({ page }) => {
  await login(page, 'ioana@bookpadel.local');
  await page.goto('/clubs');
  const message = (n: number) =>
    page.evaluate((id) => {
      const alerts = (document.querySelector('#app') as any).__vue_app__.config.globalProperties.$pinia._s.get('alerts');
      alerts.pushMessage({ id: `m-${id}`, conversationId: 'c1', sender: { id: 'x', firstName: 'Ana', lastName: 'M', avatarUrl: null }, event: null, body: `mesaj ${id}`, isDeleted: false, createdAt: new Date().toISOString() });
    }, n);
  await message(1);
  const cards = page.locator('.stack .card');
  await expect(cards).toHaveCount(1);
  await page.waitForTimeout(400); // Until it has slid in.
  const top = (await cards.first().boundingBox())!.y;
  await message(2);
  // Never two cards, not even for the length of a fade.
  const counts: number[] = [];
  for (let i = 0; i < 10; i++) {
    counts.push(await cards.count());
    await page.waitForTimeout(40);
  }
  expect(Math.max(...counts)).toBe(1);
  await expect(cards.first()).toContainText('mesaj 2');
  expect((await cards.first().boundingBox())!.y).toBe(top);
});
