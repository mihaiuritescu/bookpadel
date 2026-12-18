import { expect } from '@playwright/test';
import { look, newEmail, PASSWORD, register, test, uniqueName } from './helpers.ts';

test('a player deletes their account, and the conversation stays for the other', async ({ page, browser }) => {
  const name = uniqueName('Sterg');
  await register(page, newEmail(), 'Jucător', name);
  await page.getByRole('link', { name: 'Completez mai târziu' }).click();

  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  const otherEmail = newEmail();
  await register(other, otherEmail);
  await other.getByRole('link', { name: 'Completez mai târziu' }).click();
  await expect(other).toHaveURL(/\/home/);
  const { user: me } = await (await page.request.get('/api/auth/session')).json();
  const { user: friend } = await (await other.request.get('/api/auth/session')).json();
  const sent = await page.request.post(`/api/conversations/with/${friend.id}`, { data: { body: 'Ne vedem sâmbătă' } });
  const { conversationId } = (await sent.json()).message;

  await page.goto('/profile');
  const button = page.getByRole('button', { name: 'Șterge contul' });
  const dialog = page.getByRole('dialog', { name: 'Șterge contul' });
  const confirm = dialog.getByRole('button', { name: 'Șterge definitiv' });
  await button.click();
  await expect(dialog.getByText('nu mai poate fi recuperat')).toBeVisible();
  await expect(confirm).toBeEnabled();
  await look(page, 'delete-account');
  await confirm.click();
  await expect(dialog.getByText('Completează acest câmp.')).toBeVisible();
  const password = dialog.getByLabel('Parola pentru ștergere', { exact: true });
  await password.fill('nu este parola');
  await confirm.click();
  const alert = dialog.getByRole('alert').filter({ hasText: 'Parola actuală este greșită.' });
  await expect(alert).toBeVisible();
  expect(await alert.evaluate((box) => box.scrollHeight - box.clientHeight), 'the error is cut').toBeLessThanOrEqual(1);
  await look(page, 'delete-account-error');
  await dialog.getByRole('button', { name: 'Renunță' }).click();
  await expect(password).toHaveCount(0);

  await button.click();
  await expect(confirm).toBeEnabled();
  await expect(password).toHaveValue('');
  await password.fill(PASSWORD);
  await confirm.click();
  await expect(page.getByText('Contul tău a fost șters.')).toBeVisible();
  await expect(page).toHaveURL('/');
  expect((await (await page.request.get('/api/auth/session')).json()).user).toBeNull();

  await other.goto(`/messages/${conversationId}`);
  await expect(other.getByRole('heading', { name: 'Jucător șters' })).toBeVisible();
  await expect(other.getByRole('log').getByText('Ne vedem sâmbătă')).toBeVisible();
  await expect(other.getByText(name)).toHaveCount(0);
  await expect(other.locator(`a[href="/players/${me.id}"]`)).toHaveCount(0);
  await look(other, 'deleted-player-conversation');
  await otherContext.close();
});

test('the summary shows the bookings that deleting cancels', async ({ page }) => {
  await register(page, newEmail());
  await page.getByRole('link', { name: 'Completez mai târziu' }).click();
  await expect(page).toHaveURL(/\/home/);
  // Made up, so that no court is booked that other tests need.
  await page.route('**/api/me/deletion', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({
          json: {
            version: 'shown',
            cancels: [
              { id: 'a', clubName: 'Padel Demo București', date: '2026-12-24', start: 990, refund: 0, charge: 18_000, keepsPayment: true },
              { id: 'b', clubName: 'Padel Demo București', date: '2026-12-28', start: 1080, refund: 6_750, charge: 0, keepsPayment: false },
            ],
            leaves: [{ id: 'c', clubName: 'Clubul de Padel cu un nume foarte lung din Cluj-Napoca', date: '2026-12-30', start: 600, refund: 5_250, keepsPayment: false }],
            owed: [{ id: 'd', clubName: 'Padel Demo București', date: '2026-12-10', start: 1200, amount: 13_500 }],
          },
        })
      : route.continue(),
  );
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Șterge contul' }).click();
  const dialog = page.getByRole('dialog', { name: 'Șterge contul' });
  for (const text of ['Se mai iau 180', 'Primești înapoi 67,5 lei', 'Ieși din aceste meciuri', 'Rămân de plată']) {
    await expect(dialog.getByText(text).first()).toBeVisible();
  }
  // The buttons stay in sight however long the summary is.
  await expect(dialog.getByRole('button', { name: 'Șterge definitiv' })).toBeInViewport();
  await page.screenshot({ path: `results/screens/${test.info().project.name}-delete-account-summary.png` });
  // What they saw is checked when they confirm, and this was made up.
  await dialog.getByLabel('Parola pentru ștergere', { exact: true }).fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Șterge definitiv' }).click();
  await expect(dialog.getByText('Între timp s-a schimbat')).toBeVisible();
});
