import { Buffer } from 'node:buffer';
import { expect } from '@playwright/test';
import { fillRegistration, linkFromEmail, look, MAILPIT, newEmail, PASSWORD, register, switchToEnglish, test } from './helpers.ts';
import { nextUpload, noisyPng } from './images.ts';

test('a player registers by email and completes the profile', async ({ page }) => {
  const email = newEmail();
  await page.goto('/');
  await look(page, 'landing');
  await page.goto('/register');
  await page.getByRole('button', { name: 'Continuă' }).click();
  await expect(page.getByText('Completează acest câmp.').first()).toBeVisible();
  await look(page, 'register-errors');

  await register(page, email);
  await expect(page.getByRole('heading', { name: 'Cum joci, Ștefan?' })).toBeVisible();
  await page.getByRole('radio', { name: '3,5' }).check({ force: true });
  await expect(page.getByText('Ai trecut de nivelul 3')).toBeVisible();
  await page.getByText('Stânga', { exact: true }).click();
  await look(page, 'welcome');
  await page.getByRole('button', { name: 'Salvează și continuă' }).click();
  await expect(page.getByText('3,5')).toBeVisible();
  await look(page, 'home');
});

test('a large avatar is shrunk before it is sent', async ({ page }) => {
  await register(page, newEmail());
  await page.getByRole('link', { name: 'Completez mai târziu' }).click();
  await page.goto('/profile');
  const sent = nextUpload(page, '/api/me/avatar');
  await page.getByTestId('avatar-input').setInputFiles({ name: 'eu.png', mimeType: 'image/png', buffer: noisyPng(2600, 1500) });
  const file = await sent;
  expect(file.type).toBe('image/jpeg');
  expect(file.bytes).toBeLessThan(5 * 1024 * 1024);
  await expect(page.getByText('Poza a fost salvată.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Meniul contului' }).locator('img')).toHaveJSProperty('naturalWidth', 400);
});

test('profile changes, photo and language survive a reload', async ({ page }) => {
  await register(page, newEmail());
  await page.getByRole('link', { name: 'Completez mai târziu' }).click();
  await page.goto('/profile');

  // The details show first; they become a form when asked.
  await page.locator('section').filter({ has: page.getByRole('heading', { name: 'Date personale' }) }).getByRole('button', { name: 'Modifică' }).click();
  await page.getByLabel('Prenume').fill('Ana-Maria');
  await page.getByRole('button', { name: 'Salvează modificările' }).first().click();
  await expect(page.getByText('Modificările au fost salvate.')).toBeVisible();

  const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const upload = (buffer: Buffer) =>
    page.getByTestId('avatar-input').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer });
  await upload(Buffer.from('not an image'));
  await expect(page.getByText('Fișierul nu este o imagine')).toBeVisible();
  await upload(Buffer.from(pixel, 'base64'));
  await expect(page.getByRole('button', { name: 'Șterge poza' })).toBeVisible();

  await switchToEnglish(page);
  await expect(page.getByRole('heading', { name: 'Your details' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.reload();
  await expect(page.locator('section').filter({ has: page.getByRole('heading', { name: 'Your details' }) }).getByText('Ana-Maria', { exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page).toHaveTitle('Profile · BookPadel');
  await expect(page.getByRole('button', { name: /Meniul contului|Account menu/ }).locator('img')).toHaveJSProperty('naturalWidth', 400);
  await look(page, 'profile-en');
});

test('a forgotten password is replaced through the emailed link', async ({ page, request }) => {
  const email = newEmail();
  await register(page, email, 'Club');
  await expect(page.getByRole('heading', { name: 'Adaugă clubul tău' })).toBeVisible();
  await page.getByRole('button', { name: 'Meniul contului' }).click();
  await page.getByText('Ieși din cont').click();
  await expect(page).toHaveURL('/');

  await page.goto('/profile');
  await expect(page).toHaveURL('/login?redirect=/profile');
  await look(page, 'login');
  await page.getByRole('link', { name: 'Ai uitat parola?' }).click();
  await expect(page.getByRole('heading', { name: 'Ai uitat parola?' })).toBeVisible();
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Trimite linkul' }).click();
  await expect(page.getByRole('heading', { name: 'Verifică-ți emailul' })).toBeVisible();

  await page.goto(await linkFromEmail(request, email, 'Alege o parolă nouă'));
  await page.getByLabel('Parola nouă').fill('alta parola lunga');
  await page.getByRole('button', { name: 'Salvează parola' }).click();
  await expect(page).toHaveURL('/login');

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Parolă', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Intră în cont' }).click();
  await expect(page.getByText('Emailul sau parola sunt greșite.')).toBeVisible();
  await page.getByLabel('Parolă', { exact: true }).fill('alta parola lunga');
  await page.getByRole('button', { name: 'Intră în cont' }).click();
  await expect(page.getByRole('heading', { name: 'Adaugă clubul tău' })).toBeVisible();
});

test('registering an existing address looks the same and emails its owner', async ({ page, request }) => {
  const email = newEmail();
  await register(page, email);
  await expect(page.getByRole('heading', { name: 'Cum joci, Ștefan?' })).toBeVisible();
  await page.context().clearCookies();
  await fillRegistration(page, email);
  await look(page, 'register-sent');
  await expect(async () => {
    const { messages } = await (await request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json();
    expect(messages[0].Subject).toBe('Ai deja un cont BookPadel');
  }).toPass({ timeout: 10_000 });

  await page.goto('/complete-registration#token=not-a-real-token-at-all&email=x%40example.ro');
  await page.getByLabel('Parolă', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Creează contul' }).click();
  await expect(page.getByText('Linkul a expirat')).toBeVisible();
  // A form that can only fail again is gone; starting over is the main action.
  await expect(page.getByLabel('Parolă', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Completează din nou formularul' })).toBeVisible();
  await look(page, 'complete-expired');
});

test('pages cannot run injected scripts or be framed by other sites', async ({ page, request }) => {
  const headers = (await request.get('/login')).headers();
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['x-frame-options']).toBe('DENY');
  await page.goto('/login');
  const ran = await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.injected = true';
    document.body.append(script);
    return 'injected' in window;
  });
  expect(ran).toBe(false);
});
