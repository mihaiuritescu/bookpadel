import { expect, type Browser, type Page } from '@playwright/test';
import { linkFromEmail, login, look, newEmail, PASSWORD, register, fillRegistration, switchToEnglish, test, uniqueName } from './helpers.ts';

/** Another person on another device. */
async function person(browser: Browser, email?: string, password?: string) {
  const context = await browser.newContext({ baseURL: 'http://localhost:5173', locale: 'ro-RO' });
  const page = await context.newPage();
  if (email) await login(page, email, password);
  return page;
}

/** Books a doubles court through the API; the pages for that have their own test. */
async function book(page: Page, daysAhead: number): Promise<string> {
  const { clubs } = await (await page.request.get('/api/clubs?q=Demo Bucure')).json();
  const date = new Date(Date.now() + daysAhead * 86_400_000).toISOString().slice(0, 10);
  const { courts } = await (await page.request.get(`/api/clubs/${clubs[0].id}/availability?date=${date}`)).json();
  const { start, options } = courts[0].starts.at(-4);
  const data = { courtId: courts[0].courtId, date, start, duration: options[0].duration, expectedPrice: options[0].price, payment: 'club' };
  const { booking } = await (await page.request.post('/api/bookings', { data })).json();
  await page.goto(`/bookings/${booking.id}`);
  await expect(page.getByRole('heading', { name: 'Jucători' })).toBeVisible();
  return booking.id;
}
const send = async (page: Page, text: string) => {
  await page.getByLabel('Scrie un mesaj').fill(text);
  await page.getByRole('button', { name: 'Trimite', exact: true }).click();
};
const bubble = (page: Page, text: string) => page.locator('.bubble').filter({ hasText: text });

test('a match fills up by invitation, guest and link, and its players chat live', async ({ page, browser }, info) => {
  test.setTimeout(150_000);
  const isPhone = info.project.name === 'phone';
  await login(page, isPhone ? 'stefan@bookpadel.local' : 'ana@bookpadel.local');
  const vlad = await person(browser, 'vlad@bookpadel.local');
  await vlad.goto('/home');
  const matchId = await book(page, isPhone ? 9 : 8);

  await page.getByRole('button', { name: 'Invită jucători' }).click();
  await page.getByLabel('Caută după nume').fill('vlad dum');
  await page.getByRole('button', { name: 'Invită: Vlad Dumitru' }).click();
  await expect(page.getByText('Invitat', { exact: true })).toBeVisible();
  await page.getByLabel('Prenume').fill('Gigi');
  await page.getByRole('dialog').getByRole('button', { name: 'Adaugă', exact: true }).click();
  await expect(page.getByText('Jucătorul a fost adăugat.')).toBeVisible();
  await page.getByRole('button', { name: 'Creează un link' }).click();
  const link = await page.getByLabel('Link de invitație').inputValue();
  await look(page, 'invite');
  await page.getByRole('button', { name: 'Gata' }).click();
  await expect(page.getByText('Nu au răspuns încă')).toBeVisible();

  // Vlad's page was open all along: the bell counts without a reload, and the invitation says so on its own.
  await expect(vlad.getByRole('button', { name: /Notificări, \d+ noi/ })).toBeVisible();
  const invitation = vlad.getByRole('alert').filter({ hasText: 'te invită la un meci' });
  await expect(invitation).toBeVisible();
  await look(vlad, 'invite-alert');
  await vlad.getByRole('link', { name: 'Vezi', exact: true }).click();
  await expect(invitation).toBeHidden();
  await expect(vlad.getByText(/te invită la acest meci/)).toBeVisible();
  await look(vlad, 'invited');
  await vlad.getByRole('button', { name: 'Acceptă' }).click();
  await expect(vlad.getByText('Ești în meci.')).toBeVisible();
  // And the organiser sees him arrive.
  await expect(page.getByText('Nu au răspuns încă')).toBeHidden();
  // Every other player in the list can be blocked or reported from there; not me, not a guest.
  await expect(page.getByRole('button', { name: /^Mai multe acțiuni/ })).toHaveCount(1);
  await page.getByRole('button', { name: 'Mai multe acțiuni: Vlad Dumitru' }).click();
  await expect(page.getByText('Raportează', { exact: true })).toBeVisible();
  await expect(page.getByText('Blochează', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  // Someone new opens the link, has no account, and still ends up in the match.
  const newcomer = await person(browser);
  const [email, name] = [newEmail(), uniqueName('Nou')];
  await newcomer.goto(link);
  await expect(newcomer.getByText(/Gigi/)).toBeVisible();
  await look(newcomer, 'join');
  await newcomer.getByRole('main').getByRole('link', { name: 'Creează cont' }).click();
  await expect(newcomer).toHaveURL('/register');
  await fillRegistration(newcomer, email, 'Jucător', name);
  await newcomer.goto(await linkFromEmail(newcomer.request, email, 'Finalizează crearea contului'));
  await newcomer.getByLabel('Parolă', { exact: true }).fill(PASSWORD);
  await newcomer.getByRole('button', { name: 'Creează contul' }).click();
  await newcomer.getByRole('link', { name: 'Completez mai târziu' }).click();
  await newcomer.getByRole('button', { name: 'Intră în meci' }).click();
  await expect(newcomer).toHaveURL(`/bookings/${matchId}`);
  // Not the alert that says they came in, which is on screen too.
  await expect(page.getByRole('main').getByText(name)).toBeVisible();
  await expect(page.getByText('Loc liber')).toBeHidden();
  await look(page, 'match-full');

  await page.getByRole('link', { name: 'Mesajele meciului' }).click();
  await vlad.getByRole('link', { name: 'Mesajele meciului' }).click();
  await expect(vlad.locator('.event', { hasText: `${name} a intrat în meci` })).toBeVisible();
  await send(page, 'Cine aduce mingile?');
  await expect(bubble(vlad, 'Cine aduce mingile?')).toBeVisible();
  await send(vlad, 'Eu!\nȘi o rachetă în plus <b>nouă</b>');
  await expect(bubble(page, 'Și o rachetă în plus <b>nouă</b>')).toBeVisible();
  // The newcomer is not looking: a number appears instead.
  await expect(newcomer.getByRole('link', { name: /Mesaje/ }).filter({ hasText: '1' }).first()).toBeVisible();
  await look(page, 'chat');

  await newcomer.getByRole('button', { name: 'Ieși din meci' }).click();
  await newcomer.getByRole('dialog').getByRole('button', { name: 'Ieși din meci' }).click();
  await expect(newcomer).toHaveURL('/bookings');
  await expect(page.locator('.event', { hasText: `${name} a ieșit din meci` })).toBeVisible();
});

test('an open match is found by level, and the organiser decides who plays', async ({ page, browser }, info) => {
  test.setTimeout(90_000);
  const isPhone = info.project.name === 'phone';
  await login(page, isPhone ? 'stefan@bookpadel.local' : 'ana@bookpadel.local');
  const matchId = await book(page, isPhone ? 11 : 10);
  await page.getByRole('button', { name: 'Caută jucători' }).click();
  await page.getByLabel('Nivel de la').selectOption('6,0');
  await page.getByLabel('până la').selectOption('3,0');
  await page.getByRole('dialog').getByText('La cerere').click();
  await page.getByRole('button', { name: 'Salvează' }).click();
  await expect(page.getByText('Nivelul maxim nu poate fi sub cel minim.')).toBeVisible();
  await page.getByLabel('Nivel de la').selectOption('4,5');
  await page.getByLabel('până la').selectOption('6,0');
  await look(page, 'publish');
  await page.getByRole('button', { name: 'Salvează' }).click();
  await expect(page.getByText('Meci deschis · Nivel 4,5–6,0')).toBeVisible();

  // Ioana is a 2.5: not in her list until she asks for every level, and she cannot get in.
  const ioana = await person(browser, 'ioana@bookpadel.local');
  const row = (who: Page) => who.locator(`a[href="/bookings/${matchId}"]`);
  await ioana.goto('/matches');
  await expect(ioana.getByText(/Niciun meci deschis|loc/).first()).toBeVisible();
  await expect(row(ioana)).toBeHidden();
  await ioana.getByLabel('Doar pentru nivelul meu').uncheck();
  await row(ioana).click();
  await ioana.getByRole('button', { name: 'Cere un loc' }).click();
  await expect(ioana.getByText('Nivelul tău nu se potrivește cu acest meci.')).toBeVisible();

  const vlad = await person(browser, 'vlad@bookpadel.local');
  await vlad.goto('/matches');
  await look(vlad, 'open-matches');
  await row(vlad).click();
  await vlad.getByRole('button', { name: 'Cere un loc' }).click();
  await expect(vlad.getByText('Ai cerut un loc.')).toBeVisible();
  await page.getByRole('button', { name: 'Acceptă: Vlad Dumitru' }).click();
  await expect(vlad.getByRole('link', { name: 'Mesajele meciului' })).toBeVisible();

  await page.getByRole('button', { name: 'Anulează rezervarea' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Anulează rezervarea' }).click();
  await expect(vlad.getByText('Organizatorul a anulat acest meci.')).toBeVisible();
  await page.getByRole('link', { name: 'Rezervă din nou cu același grup' }).click();
  // Tomorrow, because late in the evening nothing is free today any more.
  await page.getByRole('group', { name: 'Ziua' }).getByRole('radio').nth(1).check({ force: true });
  await page.locator('.times label:not(.taken)').first().click();
  await page.locator('.side .choice').first().click();
  await expect(page.getByText('Trimitem invitații și către: Vlad.')).toBeVisible();
});

test('strangers meet through requests, and can block and report', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const [email, name] = [newEmail(), uniqueName('Curios')];
  await register(page, email, 'Jucător', name);
  await page.getByRole('link', { name: 'Completez mai târziu' }).click();
  await page.goto('/friends');
  await page.getByLabel('Caută jucători după nume').fill('ioana turc');
  await look(page, 'friends-search');
  await page.getByRole('button', { name: 'Adaugă la prieteni: Ioana Țurcanu' }).click();
  await expect(page.getByRole('button', { name: 'Retrage cererea: Ioana Țurcanu' })).toBeVisible();
  await page.getByRole('link', { name: /Ioana Țurcanu/ }).click();
  await look(page, 'player');
  await page.getByRole('link', { name: 'Trimite mesaj' }).click();
  await expect(page.getByText('Poți trimite un singur mesaj')).toBeVisible();
  await send(page, 'Salut! Cauți partener?');
  await expect(page.getByText('Poți scrie din nou după ce îți răspunde.')).toBeVisible();

  const ioana = await person(browser, 'ioana@bookpadel.local');
  await ioana.goto('/messages');
  await ioana.getByRole('link', { name: new RegExp(name) }).click();
  await expect(bubble(ioana, 'Cauți partener?')).toBeVisible();
  await look(ioana, 'request');
  await ioana.getByRole('button', { name: 'Acceptă' }).click();
  await send(ioana, 'Da, sâmbătă?');
  await expect(bubble(page, 'Da, sâmbătă?')).toBeVisible();
  await send(page, 'Hai!');
  await expect(bubble(ioana, 'Hai!')).toBeVisible();
  // No alert for what is written in the chat she is reading.
  await expect(ioana.locator('.stack .card')).toHaveCount(0);
  await look(ioana, 'direct-chat');

  // Elsewhere in the app a message is an alert, with a way to answer.
  await ioana.goto('/friends');
  await send(page, 'Ești pe aproape?');
  const message = ioana.locator('.stack .card').filter({ hasText: 'Ești pe aproape?' });
  await expect(message).toContainText(`${name} Țurcanu`);
  await look(ioana, 'message-alert');
  await message.getByRole('link', { name: 'Răspunde' }).click();
  await expect(bubble(ioana, 'Ești pe aproape?')).toBeVisible();
  await expect(ioana.locator('.stack .card')).toHaveCount(0);

  await ioana.goto('/friends');
  await ioana.getByRole('button', { name: new RegExp(`Acceptă cererea: ${name}`) }).click();
  await expect(ioana.getByText('Sunteți prieteni.')).toBeVisible();
  await ioana.getByRole('link', { name: new RegExp(`^.*${name} Țurcanu`) }).first().click();
  await ioana.getByRole('button', { name: 'Mai multe acțiuni' }).click();
  await ioana.getByText('Raportează', { exact: true }).click();
  await ioana.getByRole('button', { name: 'Trimite raportarea' }).click();
  await expect(ioana.getByText('Completează acest câmp.')).toBeVisible();
  await ioana.getByLabel('Reclame sau spam').check();
  await ioana.getByLabel('Detalii').fill('Trimite reclame.');
  await look(ioana, 'report');
  await ioana.getByRole('button', { name: 'Trimite raportarea' }).click();
  await expect(ioana.getByText('Am primit raportarea.')).toBeVisible();
  await ioana.getByRole('button', { name: 'Mai multe acțiuni' }).click();
  await ioana.getByText('Blochează', { exact: true }).click();
  await ioana.getByRole('dialog').getByRole('button', { name: 'Blochează' }).click();
  await expect(ioana.getByText('Ai blocat acest jucător.')).toBeVisible();
  await send(page, 'Mai ești?');
  await expect(page.getByText('Nu puteți comunica.')).toBeVisible();
  // Who was blocked can still report and block back from the conversation, as with anyone suspended.
  await page.reload();
  await page.getByRole('button', { name: 'Mai multe acțiuni' }).click();
  await page.getByText('Raportează', { exact: true }).click();
  await page.getByRole('dialog').getByLabel('Jigniri sau hărțuire').check();
  await page.getByRole('dialog').getByRole('button', { name: 'Trimite raportarea' }).click();
  await expect(page.getByText('Am primit raportarea.')).toBeVisible();
  await page.getByRole('button', { name: 'Mai multe acțiuni' }).click();
  await page.getByText('Blochează', { exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Blochează' }).click();
  await expect(page.getByText('Jucătorul a fost blocat.')).toBeVisible();

  const admin = await person(browser, 'admin@bookpadel.local');
  await admin.goto('/admin/reports');
  const report = admin.getByRole('article').filter({ hasText: name }).filter({ hasText: 'Trimite reclame.' });
  await report.getByText('Mesajele dintre ei (4)').click();
  await expect(report.getByText('Cauți partener?')).toBeVisible();
  await look(admin, 'admin-reports');
  await report.getByRole('button', { name: 'Suspendă contul' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Suspendă contul' }).click();
  await expect(report.getByText('Cont suspendat')).toBeVisible();
  await page.goto('/home');
  await expect(page).toHaveURL(/login/);
});

test('hiding from search works, and everything exists in English', async ({ page, browser }) => {
  const name = uniqueName('Ascuns');
  await register(page, newEmail(), 'Jucător', name);
  await page.getByRole('link', { name: 'Completez mai târziu' }).click();
  const vlad = await person(browser, 'vlad@bookpadel.local');
  await vlad.goto('/friends');
  const search = vlad.getByLabel('Caută jucători după nume');
  await search.fill(name);
  await expect(vlad.getByRole('link', { name: new RegExp(name) })).toBeVisible();
  await page.goto('/profile');
  await page.getByLabel('Alți jucători mă pot găsi după nume').uncheck();
  await expect(page.getByText('Modificările au fost salvate.')).toBeVisible();
  await search.fill('');
  await search.fill(name);
  await expect(vlad.getByText('Niciun jucător găsit.')).toBeVisible();

  await switchToEnglish(page);
  for (const [path, heading] of [['/matches', 'Open matches'], ['/friends', 'Friends'], ['/messages', 'Messages']]) {
    await page.goto(path!);
    await expect(page.getByRole('heading', { name: heading, exact: true }).first()).toBeVisible();
  }
  await page.getByRole('button', { name: /^Notifications/ }).click();
  await expect(page.getByRole('heading', { name: 'Notifications', exact: true })).toBeVisible();
});
