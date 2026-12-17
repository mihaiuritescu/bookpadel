import { readFile } from 'node:fs/promises';
import { expect, type Locator, type Page } from '@playwright/test';
import { look, newEmail, PASSWORD, register, switchToEnglish, test } from './helpers.ts';

/** The files are stored as they are, so their text can be read in the ZIP itself. */
async function download(page: Page, start: () => Promise<void>): Promise<string> {
  const [file] = await Promise.all([page.waitForEvent('download'), start()]);
  expect(file.suggestedFilename()).toMatch(/^bookpadel-\d{4}-\d\d-\d\d\.zip$/);
  expect(await file.failure()).toBeNull();
  const content = await readFile(await file.path());
  expect(content.subarray(0, 4).toString('latin1')).toBe('PK\u0003\u0004');
  return content.toString('utf8');
}

const cutBy = (box: Locator) => box.evaluate((element) => element.scrollHeight - element.clientHeight);

test('a player downloads their data with their password', async ({ page }) => {
  const email = newEmail();
  await register(page, email);
  await page.getByRole('link', { name: 'Completez mai târziu' }).click();
  await page.goto('/profile');
  const button = page.getByRole('button', { name: 'Descarcă datele mele' });
  const password = page.getByLabel('Parola contului', { exact: true });
  const dialog = page.getByRole('dialog', { name: 'Descarcă datele mele' });

  // Only the button until it is clicked.
  await expect(button).toBeVisible();
  await expect(password).toHaveCount(0);
  await expect(page.getByText('Descarcă un fișier ZIP')).toHaveCount(0);
  await look(page, 'data-export');

  await button.click();
  await expect(password).toBeFocused();
  await look(page, 'data-export-dialog');
  await password.press('Enter');
  await expect(dialog.getByText('Completează acest câmp.')).toBeVisible();
  await password.fill('nu este parola');
  await password.press('Enter');
  const alert = dialog.getByRole('alert').filter({ hasText: 'Parola actuală este greșită.' });
  await expect(alert).toBeVisible();
  await look(page, 'data-export-error');
  expect(await cutBy(alert), 'the error is cut').toBeLessThanOrEqual(1);

  // Closing forgets what was typed and what went wrong, with Cancel and with Escape.
  await dialog.getByRole('button', { name: 'Renunță' }).click();
  await expect(password).toHaveCount(0);
  await button.click();
  await expect(password).toBeFocused();
  await expect(password).toHaveValue('');
  await expect(alert).toHaveCount(0);
  await password.fill('ceva');
  await password.press('Escape');
  await expect(password).toHaveCount(0);
  await button.click();
  await expect(password).toBeFocused();
  await expect(password).toHaveValue('');

  await password.fill(PASSWORD);
  const data = await download(page, () => password.press('Enter'));
  expect(data).toContain(email);
  expect(data).toContain('messages.json');
  await expect(page.getByText('Descărcarea a început.')).toBeVisible();
  await expect(password).toHaveCount(0);
  await expect(page).toHaveURL('/profile');
});

test('a club account downloads its data, in English too', async ({ page }) => {
  const email = newEmail();
  await register(page, email, 'Club');
  await expect(page.getByRole('heading', { name: 'Adaugă clubul tău' })).toBeVisible();
  await page.goto('/profile');
  await switchToEnglish(page);
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Download my data' }).click();
  const dialog = page.getByRole('dialog', { name: 'Download my data' });
  await dialog.getByLabel('Account password', { exact: true }).fill(PASSWORD);
  await look(page, 'data-export-club-en');
  const data = await download(page, () => dialog.getByRole('button', { name: 'Download', exact: true }).click());
  expect(data).toContain(email);
  expect(data).toContain('club.json');
  expect(data).toContain('README.txt');
});
