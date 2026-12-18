import { expect } from '@playwright/test';
import { linkFromEmail, login, look, newEmail, PASSWORD, register, test } from './helpers.ts';

test('a suspended player gets their data and deletes the account through an admin’s link', async ({ page, browser, request }) => {
  const email = newEmail();
  await register(page, email);
  await page.getByRole('link', { name: 'Completez mai târziu' }).click();
  await expect(page).toHaveURL(/\/home/);
  const { user } = await (await page.request.get('/api/auth/session')).json();

  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await login(admin, 'admin@bookpadel.local');
  await admin.request.put(`/api/admin/players/${user.id}/suspended`, { data: { suspended: true } });

  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Parolă', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Intră în cont' }).click();
  await expect(page.getByText('să contești suspendarea, scrie echipei BookPadel.')).toBeVisible();
  await look(page, 'login-suspended');

  await admin.goto('/admin/data-requests');
  await admin.getByLabel('Email').fill(email);
  await admin.getByRole('button', { name: 'Verifică' }).click();
  await expect(admin.getByText('Contul este suspendat.')).toBeVisible();
  await look(admin, 'admin-data-requests');
  await admin.getByRole('button', { name: 'Trimite linkul' }).click();
  await expect(admin.getByText('Linkul a fost trimis.')).toBeVisible();

  await page.goto(await linkFromEmail(request, email, 'Cererea ta despre datele personale'));
  await expect(page.getByRole('heading', { name: 'Datele tale personale' })).toBeVisible();
  expect(page.url()).not.toContain('token');
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descarcă datele mele' }).click()]);
  expect(await file.failure()).toBeNull();
  await look(page, 'data-request');

  await page.getByRole('button', { name: 'Șterge contul' }).click();
  const dialog = page.getByRole('dialog', { name: 'Șterge contul' });
  await dialog.getByRole('button', { name: 'Șterge definitiv' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Contul tău a fost șters.' })).toBeVisible();

  await admin.getByRole('button', { name: 'Verifică' }).click();
  await expect(admin.getByText('a fost șters cât era suspendat')).toBeVisible();
  await look(admin, 'admin-data-requests-barred');
  await adminContext.close();
});

test('a club account sees where to write to be deleted', async ({ page }) => {
  await login(page, 'club@bookpadel.local');
  await page.goto('/profile');
  await expect(page.getByText('Ca să ștergi acest cont')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Șterge contul' })).toHaveCount(0);
});
