import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
import { look, newEmail, PASSWORD, register, switchToEnglish, test } from './helpers.ts';

/** The files are stored as they are, so their text can be read in the ZIP itself. */
async function download(page: Page, button: string): Promise<string> {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: button }).click()]);
  expect(file.suggestedFilename()).toMatch(/^bookpadel-\d{4}-\d\d-\d\d\.zip$/);
  expect(await file.failure()).toBeNull();
  const content = await readFile(await file.path());
  expect(content.subarray(0, 4).toString('latin1')).toBe('PK\u0003\u0004');
  return content.toString('utf8');
}

test('a player downloads their data with their password', async ({ page }) => {
  const email = newEmail();
  await register(page, email);
  await page.getByRole('link', { name: 'Completez mai târziu' }).click();
  await page.goto('/profile');
  const password = page.getByLabel('Parola contului', { exact: true });

  await page.getByRole('button', { name: 'Descarcă datele mele' }).click();
  await expect(page.getByText('Completează acest câmp.')).toBeVisible();
  await password.fill('nu este parola');
  await page.getByRole('button', { name: 'Descarcă datele mele' }).click();
  const alert = page.getByRole('alert').filter({ hasText: 'Parola actuală este greșită.' });
  await expect(alert).toBeVisible();
  expect(await alert.evaluate((box) => box.scrollHeight - box.clientHeight), 'the error is cut').toBeLessThanOrEqual(1);
  await look(page, 'data-export-error');

  await password.fill(PASSWORD);
  const data = await download(page, 'Descarcă datele mele');
  expect(data).toContain(email);
  expect(data).toContain('messages.json');
  await expect(page.getByText('Descărcarea a început.')).toBeVisible();
  await expect(password).toHaveValue('');
  await expect(page).toHaveURL('/profile');
  await look(page, 'data-export');
});

test('a club account downloads its data, in English too', async ({ page }) => {
  const email = newEmail();
  await register(page, email, 'Club');
  await expect(page.getByRole('heading', { name: 'Adaugă clubul tău' })).toBeVisible();
  await page.goto('/profile');
  await switchToEnglish(page);
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Account password', { exact: true }).fill(PASSWORD);
  const data = await download(page, 'Download my data');
  expect(data).toContain(email);
  expect(data).toContain('club.json');
  expect(data).toContain('README.txt');
  await look(page, 'data-export-club-en');
});
