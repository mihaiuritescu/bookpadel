import { expect, test as base, type APIRequestContext, type Page } from '@playwright/test';
import { resetRateLimits } from './reset-limits.ts';

export const MAILPIT = process.env.MAILPIT_URL ?? 'http://mailpit:8025';
export const PASSWORD = 'parola mea lunga';

// Every test also fails on browser errors and on pages that scroll sideways.
export const test = base.extend<{ health: void }>({
  health: [
    async ({ page }, use) => {
      await resetRateLimits();
      const problems: string[] = [];
      page.on('pageerror', (error) => problems.push(error.message));
      page.on('console', (message) => {
        const expected = /Failed to load resource|Executing inline script violates|GL Driver Message/.test(message.text());
        if (['error', 'warning'].includes(message.type()) && !expected) problems.push(message.text());
      });
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

/** Waits until nothing is moving (ripples, sliding menus, fades); looping animations such as placeholders do not count. */
export async function settle(page: Page) {
  await page
    .waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running' || animation.effect?.getTiming().iterations === Infinity), undefined, { timeout: 3000 })
    .catch(() => {});
}

/** Checks that the page does not scroll sideways. With E2E_SCREENSHOTS=1 it also saves a picture of it in results/screens. */
export async function look(page: Page, name: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name} scrolls sideways`).toBeLessThanOrEqual(0);
  if (!process.env.E2E_SCREENSHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
  await page.screenshot({ path: `results/screens/${test.info().project.name}-${name}.png`, fullPage: true, animations: 'disabled' });
}

export async function linkFromEmail(request: APIRequestContext, to: string, subject: string): Promise<string> {
  let link = '';
  await expect(async () => {
    const query = encodeURIComponent(`to:"${to}" subject:"${subject}"`);
    const { messages } = await (await request.get(`${MAILPIT}/api/v1/search?query=${query}`)).json();
    const { Text } = await (await request.get(`${MAILPIT}/api/v1/message/${messages[0].ID}`)).json();
    link = Text.match(/http\S+#token=\S+/)[0];
  }).toPass({ timeout: 10_000 });
  return link;
}

type AccountType = 'Jucător' | 'Club';

export async function fillRegistration(page: Page, email: string, type: AccountType = 'Jucător', firstName = 'Ștefan') {
  if (!page.url().includes('/register')) await page.goto('/register');
  await page.getByText(type, { exact: true }).click();
  await page.getByLabel('Prenume').fill(firstName);
  await page.getByLabel('Nume', { exact: true }).fill('Țurcanu');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Continuă' }).click();
  await expect(page.getByRole('heading', { name: 'Verifică-ți emailul' })).toBeVisible();
}

export async function register(page: Page, email: string, type?: AccountType, firstName?: string) {
  await fillRegistration(page, email, type, firstName);
  await page.goto(await linkFromEmail(page.request, email, 'Finalizează crearea contului'));
  await expect(page.getByLabel('Email')).toHaveValue(email);
  expect(page.url()).not.toContain('token');
  await page.getByLabel('Parolă', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Creează contul' }).click();
}

export const newEmail = () => `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.ro`;

export async function login(page: Page, email: string, password = 'padel-demo-2026') {
  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Parolă', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Intră în cont' }).click();
  await expect(page).not.toHaveURL(/login/);
}

/** Visitors have the languages in the header; once logged in they are in the account menu. */
export async function switchToEnglish(page: Page) {
  const header = page.locator('button[aria-label="English"]').filter({ visible: true });
  if ((await header.count()) > 0) {
    await header.first().click();
    return;
  }
  await page.getByRole('button', { name: 'Meniul contului' }).click();
  await page.getByRole('radio', { name: 'English' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('radio', { name: 'English' })).toBeHidden();
}

/** A name nobody else has, made of letters only. */
export const uniqueName = (start: string) =>
  start + [...String(Date.now())].map((digit) => 'abcdefghij'[Number(digit)]).join('');
