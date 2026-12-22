import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
import { login, look, newEmail, register, test, uniqueName } from './helpers.ts';

/** Never the real tax office. */
const fakeRegister = (page: Page) =>
  page.route('**/api/billing/companies/*', (route) =>
    route.request().url().endsWith('/14399840')
      ? route.fulfill({
          json: { cui: '14399840', name: 'FIRMA DE TEST SRL', regNumber: 'J2020000001400', county: 'B', city: 'Sector 6', address: 'Șos. Virtuții, nr. 148' },
        })
      : route.fulfill({ status: 404, json: { error: { code: 'company_not_found' } } }),
  );

/** A free time at the demo club, opened with everything chosen except who the invoice is for. */
async function openBooking(page: Page, daysAhead: number) {
  const { clubs } = await (await page.request.get('/api/clubs?q=Demo Bucure')).json();
  const date = new Date(Date.now() + daysAhead * 86_400_000).toISOString().slice(0, 10);
  const { courts } = await (await page.request.get(`/api/clubs/${clubs[0].id}/availability?date=${date}`)).json();
  const { start, options } = courts[0].starts.at(-1);
  await page.goto(`/clubs/${clubs[0].id}?date=${date}&start=${start}&duration=${options[0].duration}&court=${courts[0].courtId}&pay=club`);
}
async function pay(page: Page) {
  await expect(page.getByRole('heading', { name: 'Plată simulată' })).toBeVisible();
  await page.getByRole('button', { name: /^Plătește/ }).click();
  await expect(page.getByText('Confirmată')).toBeVisible();
}

test('a player asks for a company invoice, the club makes it, and corrects it after a refund', async ({ page, browser }, info) => {
  test.setTimeout(120_000);
  const isPhone = info.project.name === 'phone';
  const firstName = uniqueName('Ana');
  await fakeRegister(page);
  await register(page, newEmail(), 'Jucător', firstName);
  await expect(page).toHaveURL(/welcome/);
  await openBooking(page, isPhone ? 10 : 11);
  // Nothing to ask when paying at the club.
  await expect(page.getByRole('button', { name: /^Rezervă/ })).toBeEnabled();
  const invoice = page.getByRole('group', { name: 'Factura' });
  await expect(invoice).toBeHidden();

  await page.getByText('Plătesc tot terenul').click();
  const submit = page.getByRole('button', { name: /Continuă la plată/ });
  await expect(invoice.getByRole('radio', { name: 'Fără factură' })).toBeChecked();
  await expect(submit).toBeEnabled();
  await look(page, 'invoice-choice');
  await page.getByText('Pe firmă', { exact: true }).click();
  await expect(submit).toBeDisabled();
  await page.getByLabel('CUI').fill('27');
  await page.getByRole('button', { name: 'Caută' }).click();
  await expect(page.getByText('Nu am găsit nicio firmă cu acest CUI.')).toBeVisible();
  await page.getByLabel('CUI').fill('14399840');
  await page.getByRole('button', { name: 'Caută' }).click();
  await expect(page.getByLabel('Denumirea firmei')).toHaveValue('FIRMA DE TEST SRL');
  // So the club's list shows which one is ours.
  const company = `${firstName} SRL`;
  await page.getByLabel('Denumirea firmei').fill(company);
  await look(page, 'invoice-company');
  await page.getByRole('button', { name: 'Salvează firma' }).click();
  await expect(page.getByText('CUI 14399840, J2020000001400')).toBeVisible();
  await submit.click();
  await pay(page);
  await expect(page.getByText(`pentru ${company}. Clubul o emite în curând.`)).toBeVisible();
  const url = page.url();
  await look(page, 'invoice-requested');

  const context = await browser.newContext({ baseURL: 'http://localhost:5173', locale: 'ro-RO' });
  const club = await context.newPage();
  await login(club, 'bucuresti@bookpadel.local');
  await club.goto('/club/invoicing');
  const request = club.getByRole('listitem').filter({ hasText: company });
  await expect(request.getByText('Șos. Virtuții, nr. 148, Sector 6, București')).toBeVisible();
  await look(club, 'club-invoices');
  await request.getByRole('button', { name: 'Am emis-o' }).click();
  await expect(request.getByText('Completează acest câmp.')).toBeVisible();
  await request.getByLabel('Seria și numărul facturii').fill('BP 101');
  await request.locator('input[type=file]').setInputFiles({ name: 'factura.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7 test') });
  await request.getByRole('button', { name: 'Am emis-o' }).click();
  await expect(club.getByRole('listitem').filter({ hasText: `BP 101 · ${company}` })).toBeVisible();

  // The player sees it without reloading.
  await expect(page.getByText('Factura BP 101')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Descarcă PDF' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('factura-BP-101.pdf');
  expect(await readFile(await file.path(), 'utf8')).toBe('%PDF-1.7 test');
  await look(page, 'invoice-issued');

  await page.getByRole('button', { name: 'Anulează rezervarea' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Anulează rezervarea' }).click();
  await expect(page.getByRole('main').getByText(/se întorc pe card/)).toBeVisible();
  await club.reload();
  const note = club.getByRole('listitem').filter({ hasText: company }).filter({ hasText: 'Pentru factura BP 101' });
  await expect(note).toBeVisible();
  await look(club, 'club-credit-note');
  await note.getByLabel('Numărul documentului de corecție').fill('BP 102');
  // A file the server refuses: the number is kept, and the message says what went wrong.
  await note.locator('input[type=file]').setInputFiles({ name: 'nota.pdf', mimeType: 'application/pdf', buffer: Buffer.from('nu e un PDF') });
  await note.getByRole('button', { name: 'Am emis-o' }).click();
  await expect(club.getByText('Numărul a fost salvat, dar PDF-ul nu: Fișierul nu este un PDF.')).toBeVisible();
  await expect(club.getByText('Modificările au fost salvate.')).toHaveCount(0);
  await expect(club.getByRole('listitem').filter({ hasText: `BP 102 · ${company}` })).toBeVisible();
  await page.goto(url);
  await expect(page.getByText('Corecția BP 102')).toBeVisible();
  await expect(page.getByText('Clubul nu a atașat documentul.')).toBeVisible();
  await context.close();
});

test('an invoice can be asked for after paying, and taken back', async ({ page }, info) => {
  await register(page, newEmail());
  await expect(page).toHaveURL(/welcome/);
  await openBooking(page, info.project.name === 'phone' ? 10 : 11);
  await page.getByText('Plătesc tot terenul').click();
  await page.getByRole('button', { name: /Continuă la plată/ }).click();
  await pay(page);
  await page.getByRole('button', { name: 'Cere factură' }).click();
  await expect(page.getByRole('button', { name: 'Cere factură' })).toBeDisabled();
  await page.getByRole('combobox', { name: 'Județ' }).fill('cluj');
  await page.getByRole('option', { name: 'Cluj' }).click();
  await page.getByLabel('Localitate').fill('Cluj-Napoca');
  await look(page, 'invoice-ask-later');
  await page.getByRole('button', { name: 'Salvează adresa' }).click();
  await expect(page.getByText('Cluj-Napoca, Cluj', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Cere factură' }).click();
  await expect(page.getByText('pentru Ștefan Țurcanu. Clubul o emite în curând.')).toBeVisible();
  await page.getByRole('button', { name: 'Renunță la factură' }).click();
  await expect(page.getByRole('button', { name: 'Cere factură' })).toBeVisible();
  await page.getByRole('button', { name: 'Anulează rezervarea' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Anulează rezervarea' }).click();
  await expect(page.getByText('Banii ți-au fost returnați')).toBeVisible();

  await page.goto('/profile');
  await expect(page.getByTestId('billing-summary')).toContainText('Cluj-Napoca, Cluj');
});
