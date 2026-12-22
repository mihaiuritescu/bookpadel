import { expect, type Page } from '@playwright/test';
import { login, look, newEmail, PASSWORD, register, switchToEnglish, test } from './helpers.ts';
import { expectSize, nextUpload, noisyPng, rotatedJpeg } from './images.ts';

const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Clubul meu' }).getByRole('link', { name }).click();
const saved = (page: Page) => expect(page.getByText('Modificările au fost salvate.')).toBeVisible();

async function createClub(page: Page, name: string) {
  await page.getByRole('button', { name: 'Adaugă clubul' }).click();
  await expect(page.getByText('Completează acest câmp.').first()).toBeVisible();
  await page.getByLabel('Numele clubului').fill(name);
  await page.getByRole('combobox', { name: 'Județ' }).fill('cluj');
  await page.getByRole('option', { name: 'Cluj' }).click();
  await page.getByLabel('Localitate').fill('Cluj-Napoca');
  await page.getByLabel('Adresă').fill('Strada Exemplu 3');
  await page.getByLabel('Telefon').fill('0700 111 222');
  await page.getByLabel('Parcare').check();
  await look(page, 'club-create');
  await page.getByRole('button', { name: 'Adaugă clubul' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
}

test('a club is set up, sent for approval and approved', async ({ page }) => {
  test.setTimeout(90_000);
  const email = newEmail();
  const name = `Club ${email.slice(4, 23)}`;
  await register(page, email, 'Club');
  await createClub(page, name);
  await expect(page.getByRole('button', { name: 'Trimite spre aprobare' })).toBeDisabled();
  await look(page, 'club-overview-new');

  await tab(page, 'Terenuri');
  await page.getByRole('button', { name: 'Adaugă un teren' }).click();
  await expect(page.getByLabel('Nume', { exact: true })).toHaveValue('Terenul 1');
  await page.getByRole('button', { name: 'Salvează' }).click();
  await expect(page.getByText('Dublu · Interior')).toBeVisible();
  await page.getByRole('button', { name: 'Adaugă un teren' }).click();
  await page.getByLabel('Nume', { exact: true }).fill('terenul 1');
  await page.getByText('Simplu').click();
  await page.getByText('Aer liber').click();
  await page.getByRole('button', { name: 'Salvează' }).click();
  await expect(page.getByText('Ai deja un teren cu acest nume.')).toBeVisible();
  await look(page, 'court-dialog');
  await page.getByLabel('Nume', { exact: true }).fill('Terenul mic');
  await page.getByRole('button', { name: 'Salvează' }).click();
  await expect(page.getByText('Simplu · Aer liber')).toBeVisible();

  await tab(page, 'Program');
  await page.getByRole('button', { name: 'Deschide luni' }).click();
  await page.getByRole('button', { name: 'Adaugă un interval luni' }).click();
  const monday = page.getByRole('group', { name: 'luni' });
  await monday.getByLabel('Până la').first().selectOption('23:30');
  await page.getByRole('button', { name: 'Salvează' }).first().click();
  await expect(page.getByText('Se suprapune cu un alt rând.')).toBeVisible();
  await page.getByRole('button', { name: /Șterge intervalul 23:00/ }).click();
  await monday.getByLabel('Până la').selectOption('22:00');
  await page.getByRole('button', { name: /Copiază programul de luni/ }).click();
  await look(page, 'club-schedule');

  page.once('dialog', (dialog) => dialog.dismiss());
  await tab(page, 'Prețuri');
  await expect(page).toHaveURL('/club/schedule');
  await page.getByRole('button', { name: 'Salvează' }).first().click();
  await saved(page);

  await page.getByText('1h 30').click();
  await page.getByLabel('Anulare gratuită').selectOption('12 ore înainte');
  await page.getByRole('button', { name: 'Salvează' }).nth(1).click();
  await page.getByLabel('Prima zi').fill('2030-12-25');
  await expect(page.getByLabel('Ultima zi')).toHaveValue('2030-12-25');
  await page.getByLabel('Ultima zi').fill('2030-12-26');
  await page.getByLabel('Motiv').fill('Crăciun');
  await page.getByRole('button', { name: 'Adaugă', exact: true }).click();
  await expect(page.getByText('25 decembrie 2030 – 26 decembrie 2030')).toBeVisible();

  await tab(page, 'Prețuri');
  await page.getByRole('button', { name: 'Adaugă un preț' }).click();
  const rule = (n: number) => page.getByRole('group', { name: `Prețuri ${n}` });
  await rule(1).getByLabel('Până la').selectOption('14:00');
  await page.getByRole('button', { name: 'Salvează' }).click();
  await expect(page.getByText('Scrie un preț întreg')).toBeVisible();
  await rule(1).getByLabel('Lei pe oră').fill('100');
  await expect(page.getByText('lun, mar, mie, joi, vin, sâm, dum 14:00–22:00')).toBeVisible();
  await look(page, 'club-prices-gap');
  await page.getByRole('button', { name: 'Adaugă un preț' }).click();
  await expect(rule(2).getByLabel('De la')).toHaveValue('840');
  await rule(2).getByLabel('Lei pe oră').fill('160');
  await expect(page.getByText('Tot programul are preț.')).toBeVisible();
  await page.getByLabel('Prețuri pentru').selectOption('Terenul mic');
  await page.getByRole('button', { name: 'Adaugă un preț' }).click();
  await rule(1).getByLabel('De la').selectOption('18:00');
  await rule(1).getByLabel('Până la').selectOption('22:00');
  await rule(1).getByLabel('Lei pe oră').fill('90');
  await look(page, 'club-prices');
  await page.getByRole('button', { name: 'Salvează' }).click();
  await saved(page);
  await page.reload();
  await page.getByLabel('Prețuri pentru').selectOption('Terenul mic');
  // A saved price is a tile; its form opens with the pencil.
  await expect(rule(1)).toContainText('90');
  await rule(1).getByRole('button', { name: 'Modifică 1' }).click();
  await expect(rule(1).getByLabel('Lei pe oră')).toHaveValue('90');

  await tab(page, 'Prezentare');
  await expect(page.getByText('2 terenuri active')).toBeVisible();
  await expect(page.getByText('între 90 și 160 lei/h')).toBeVisible();
  await page.getByRole('button', { name: 'Trimite spre aprobare' }).click();
  await expect(page.getByText('Așteaptă aprobarea')).toBeVisible();

  await login(page, 'admin@bookpadel.local');
  await expect(page).toHaveURL('/admin/clubs');
  await look(page, 'admin-clubs');
  await page.getByRole('link', { name }).click();
  await expect(page.getByText(email)).toBeVisible();
  await look(page, 'admin-club');
  await page.getByRole('button', { name: 'Cere modificări' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cere modificări' }).click();
  await expect(page.getByText('Completează acest câmp.')).toBeVisible();
  await page.getByRole('button', { name: 'Renunță' }).click();
  await page.getByRole('button', { name: 'Aprobă clubul' }).click();
  await expect(page.getByText('Clubul a fost aprobat.')).toBeVisible();

  await login(page, email, PASSWORD);
  await expect(page.getByText('Clubul este aprobat și apare')).toBeVisible();
  await switchToEnglish(page);
  await expect(page.getByText('2 active courts')).toBeVisible();
  await look(page, 'club-overview-en');
});

test('large and rotated photos are shrunk before they are sent', async ({ page }) => {
  await register(page, newEmail(), 'Club');
  await createClub(page, 'Club cu poze mari');
  await tab(page, 'Detalii');
  const large = noisyPng(2600, 1500);
  expect(large.length).toBeGreaterThan(10 * 1024 * 1024);
  let sent = nextUpload(page, '/api/club/photos');
  await page.getByTestId('photo-input').setInputFiles({ name: 'mare.png', mimeType: 'image/png', buffer: large });
  const first = await sent;
  expect(first.type).toBe('image/jpeg');
  expect(first.bytes).toBeLessThan(5 * 1024 * 1024);
  await expectSize(page.getByRole('img', { name: 'Poza 1' }), 1600, 923);

  sent = nextUpload(page, '/api/club/photos');
  await page.getByTestId('photo-input').setInputFiles({ name: 'telefon.jpg', mimeType: 'image/jpeg', buffer: rotatedJpeg() });
  // A new picture, so the server cannot have turned it: upright, as the phone showed it.
  expect(await sent).toMatchObject({ type: 'image/jpeg', hasExif: false });
  await expectSize(page.getByRole('img', { name: 'Poza 2' }), 600, 1200);
});

test('photos and the demo club', async ({ page }) => {
  const email = newEmail();
  await register(page, email, 'Club');
  await createClub(page, 'Club cu poze');
  await tab(page, 'Detalii');
  const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const file = { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(pixel, 'base64') };
  await page.getByTestId('photo-input').setInputFiles(file);
  await expect(page.getByRole('img', { name: 'Poza 1' })).toBeVisible();
  await page.getByTestId('photo-input').setInputFiles(file);
  await page.getByRole('button', { name: 'Fă-o principală' }).click();
  await expect(page.getByText('Poza principală a fost schimbată.')).toBeVisible();
  await page.getByRole('button', { name: 'Șterge' }).first().click();
  await expect(page.getByRole('img', { name: 'Poza 2' })).toBeHidden();
  await look(page, 'club-details');

  await login(page, 'bucuresti@bookpadel.local');
  await expect(page.getByRole('heading', { name: 'Padel Demo București' })).toBeVisible();
  await tab(page, 'Prețuri');
  await expect(page.getByText('Tot programul are preț.')).toBeVisible();
  await look(page, 'demo-prices');
  await page.goto('/admin/clubs');
  await expect(page).toHaveURL('/club');
});

test('an admin asks for changes, the club sends it again, players see its closed days, and a suspended club disappears', async ({ page }) => {
  test.setTimeout(90_000);
  const email = newEmail();
  const name = `Club ${email.slice(4, 23)}`;
  const inDays = (days: number) =>
    new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bucharest' }).format(new Date(Date.now() + days * 86_400_000));
  const closed = inDays(4);

  // Setting a club up in the pages has its own test; here it goes through the API.
  await register(page, email, 'Club');
  await expect(page.getByRole('heading', { name: 'Adaugă clubul tău' })).toBeVisible();
  const call = async (method: 'post' | 'put', path: string, data?: object) => {
    const response = await page.request[method](`/api/club${path}`, { data });
    expect(response.ok(), `${method} ${path}: ${await response.text()}`).toBe(true);
    return response.json();
  };
  const profile = { name, description: '', county: 'BV', city: 'Brașov', address: 'Str. Lungă 5', phone: '0700 333 444', website: '', amenities: [] };
  const { club } = await call('post', '', profile);
  const everyDay = [1, 2, 3, 4, 5, 6, 7];
  await call('post', '/courts', { name: 'Terenul 1', type: 'double', environment: 'indoor', isActive: true });
  await call('put', '/hours', { hours: everyDay.map((weekday) => ({ weekday, start: 480, end: 1320 })) });
  await call('put', '/prices', { rules: [{ courtId: null, weekdays: everyDay, start: 480, end: 1320, pricePerHour: 12_000 }] });
  await call('post', '/closures', { startDate: closed, endDate: closed, reason: 'Revizie' });
  await call('post', '/submit');

  await login(page, 'admin@bookpadel.local');
  await page.getByRole('link', { name }).click();
  await page.getByRole('button', { name: 'Cere modificări' }).click();
  await page.getByLabel('Motivul, trimis clubului pe email').fill('Adaugă o descriere a clubului.');
  await page.getByRole('dialog').getByRole('button', { name: 'Cere modificări' }).click();
  await expect(page.getByText('Am trimis clubului motivul.')).toBeVisible();

  await login(page, email, PASSWORD);
  await expect(page.getByText('Necesită modificări').first()).toBeVisible();
  await expect(page.getByText('Motiv: Adaugă o descriere a clubului.')).toBeVisible();
  await look(page, 'club-changes-requested');
  await tab(page, 'Detalii');
  // The details show first; the form opens with the edit button.
  await page.getByRole('button', { name: 'Modifică' }).click();
  await page.getByLabel('Descriere (opțional)').fill('Un teren acoperit, aproape de centru.');
  await page.getByRole('button', { name: 'Salvează' }).first().click();
  await saved(page);
  await tab(page, 'Prezentare');
  await page.getByRole('button', { name: 'Trimite spre aprobare' }).click();
  await expect(page.getByText('Așteaptă aprobarea').first()).toBeVisible();

  await login(page, 'admin@bookpadel.local');
  await page.goto(`/admin/clubs/${club.id}`);
  await page.getByRole('button', { name: 'Aprobă clubul' }).click();
  await expect(page.getByText('Clubul a fost aprobat.')).toBeVisible();

  await page.context().clearCookies();
  await page.goto(`/clubs?q=${encodeURIComponent(name)}`);
  await page.getByRole('link', { name, exact: true }).click();
  await expect(page.getByText('Un teren acoperit, aproape de centru.')).toBeVisible();
  await page.goto(`/clubs/${club.id}?date=${closed}`);
  await expect(page.getByText('Clubul este închis în această zi.')).toBeVisible();
  await look(page, 'club-closed-day');

  await login(page, 'admin@bookpadel.local');
  await page.goto(`/admin/clubs/${club.id}`);
  await page.getByRole('button', { name: 'Suspendă clubul' }).click();
  await page.getByLabel('Motivul, trimis clubului pe email').fill('Reclamații repetate.');
  await page.getByRole('dialog').getByRole('button', { name: 'Suspendă clubul' }).click();
  await expect(page.getByText('Clubul a fost suspendat.')).toBeVisible();

  await page.context().clearCookies();
  await page.goto(`/clubs?q=${encodeURIComponent(name)}`);
  await expect(page.getByText('Niciun club găsit.')).toBeVisible();
});
