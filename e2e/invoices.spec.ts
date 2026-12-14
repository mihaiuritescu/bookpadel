import { expect, type Page } from '@playwright/test';
import { login, look, newEmail, register, test } from './helpers.ts';

/** Never the real tax office. */
const fakeRegister = (page: Page) =>
  page.route('**/api/companies/*', (route) =>
    route.request().url().endsWith('/14399840')
      ? route.fulfill({
          json: { cui: '14399840', name: 'FIRMA DE TEST SRL', regNumber: 'J2020000001400', county: 'B', city: 'Sector 6', address: 'Șos. Virtuții, nr. 148', paysVat: true },
        })
      : route.fulfill({ status: 404, json: { error: { code: 'company_not_found' } } }),
  );

/** Clubs cannot turn invoices on yet, so the page is told that this one did. */
const withInvoices = (page: Page) =>
  page.route(/\/api\/clubs\/[^/?]+$/, async (route) => {
    const response = await route.fetch();
    const { club } = await response.json();
    await route.fulfill({ response, json: { club: { ...club, givesInvoices: true } } });
  });

test('a club fills in its invoice details from the company number', async ({ page }) => {
  await fakeRegister(page);
  await register(page, newEmail(), 'Club');
  await expect(page.getByRole('heading', { name: 'Adaugă clubul tău' })).toBeVisible();
  const club = { name: 'Club cu facturi', description: '', county: 'B', city: 'București', address: 'Str. 1', phone: '0700 000 000', website: '', amenities: [] };
  await page.request.post('/api/club', { data: club });
  await page.goto('/club/invoicing');
  await expect(page.getByText('Facturile nu se emit încă din BookPadel.')).toBeVisible();
  await page.getByLabel('CUI').fill('14399841');
  await expect(page.getByRole('button', { name: 'Caută' })).toBeDisabled();
  await page.getByRole('button', { name: 'Salvează' }).click();
  await expect(page.getByText('Verifică CUI-ul: o cifră nu se potrivește.')).toBeVisible();
  await look(page, 'club-invoicing-errors');
  await page.getByLabel('CUI').fill('RO 14399840');
  await page.getByRole('button', { name: 'Caută' }).click();
  await expect(page.getByLabel('Denumirea firmei')).toHaveValue('FIRMA DE TEST SRL');
  await expect(page.getByLabel('Firma este plătitoare de TVA')).toBeChecked();
  await page.locator('.v-select').filter({ hasText: 'Cota de TVA pentru terenuri' }).click();
  await page.getByRole('option', { name: '21%' }).click();
  await page.getByLabel('Serie').fill(`e${Date.now().toString(36)}`);
  await page.getByRole('button', { name: 'Salvează' }).click();
  await expect(page.getByText('Modificările au fost salvate.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('CUI')).toHaveValue('14399840');
  await expect(page.getByText('Sector 6')).toBeVisible();
  await look(page, 'club-invoicing');
});

test('a player says once who the invoice is for', async ({ page }) => {
  await fakeRegister(page);
  await withInvoices(page);
  await register(page, newEmail());
  await expect(page).not.toHaveURL(/register/);
  const { clubs } = await (await page.request.get('/api/clubs?q=Demo Bucure')).json();
  const date = new Date(Date.now() + 11 * 86_400_000).toISOString().slice(0, 10);
  const { courts } = await (await page.request.get(`/api/clubs/${clubs[0].id}/availability?date=${date}`)).json();
  const { start, options } = courts[0].starts.at(-1);
  await page.goto(`/clubs/${clubs[0].id}?date=${date}&start=${start}&duration=${options[0].duration}&court=${courts[0].courtId}&pay=club`);
  // Nothing to ask when paying at the club.
  await expect(page.getByRole('button', { name: /^Rezervă/ })).toBeEnabled();
  await expect(page.getByRole('group', { name: 'Factura' })).toBeHidden();

  await page.getByText('Plătesc tot terenul').click();
  const submit = page.getByRole('button', { name: /Continuă la plată/ });
  await expect(page.getByText('pe ea apare și adresa ta')).toBeVisible();
  await expect(submit).toBeDisabled();
  await look(page, 'billing-needed');
  await page.getByRole('combobox', { name: 'Județ' }).fill('cluj');
  await page.getByRole('option', { name: 'Cluj' }).click();
  await page.getByLabel('Localitate').fill('Cluj-Napoca');
  await page.getByLabel('Stradă, număr, apartament').fill('Str. Exemplu 1, ap. 2');
  await page.getByRole('button', { name: 'Salvează adresa' }).click();
  await expect(page.getByText('Str. Exemplu 1, ap. 2, Cluj-Napoca, Cluj')).toBeVisible();
  await expect(submit).toBeEnabled();

  await page.getByText('Pe firmă', { exact: true }).click();
  await expect(submit).toBeDisabled();
  await page.getByLabel('CUI').fill('27');
  await page.getByRole('button', { name: 'Caută' }).click();
  await expect(page.getByText('Nu am găsit nicio firmă cu acest CUI.')).toBeVisible();
  await page.getByLabel('CUI').fill('14399840');
  await page.getByRole('button', { name: 'Caută' }).click();
  await expect(page.getByLabel('Denumirea firmei')).toHaveValue('FIRMA DE TEST SRL');
  await look(page, 'billing-company');
  await page.getByRole('button', { name: 'Salvează firma' }).click();
  await expect(page.getByText('FIRMA DE TEST SRL, CUI 14399840')).toBeVisible();
  await look(page, 'billing-ready');
  const sent = page.waitForRequest((request) => request.url().endsWith('/api/bookings') && request.method() === 'POST');
  await submit.click();
  expect((await sent).postDataJSON()).toMatchObject({ payment: 'full', billTo: 'company' });
  await page.getByRole('link', { name: 'Înapoi fără să plătești' }).click();
  await page.getByRole('button', { name: 'Renunță la rezervare' }).click();
  await expect(page).toHaveURL(/\/clubs\//);

  // The same details are in the profile, where the company can be removed.
  await page.goto('/profile');
  await expect(page.getByLabel('Denumirea firmei')).toHaveValue('FIRMA DE TEST SRL');
  await look(page, 'billing-profile');
  await page.getByRole('button', { name: 'Șterge firma' }).click();
  await expect(page.getByText('Firma a fost ștearsă.')).toBeVisible();
  await expect(page.getByLabel('Denumirea firmei')).toHaveValue('');
});
