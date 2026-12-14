import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookings, clubInvoicing, payments } from '../src/db/schema.ts';
import { at, createClub } from './club-helpers.ts';
import { createTestApp, type TestApp } from './helpers.ts';

/** The answer of the real service, with only the parts we read. */
const register: Record<string, object> = {
  14399840: {
    date_generale: { cui: 14399840, denumire: 'DANTE INTERNATIONAL SA', nrRegCom: 'J2002000372404' },
    inregistrare_scop_Tva: { scpTVA: true },
    adresa_sediu_social: {
      sdenumire_Strada: 'Şos. Virtuţii', snumar_Strada: '148', sdetalii_Adresa: 'spatiul E47',
      sdenumire_Localitate: 'Sector 6 Mun. Bucureşti', scod_JudetAuto: 'B',
    },
  },
};
const anaf = createServer(async (request, response) => {
  let body = '';
  for await (const chunk of request) body += chunk;
  const [{ cui }] = JSON.parse(body);
  const found = register[cui];
  if (cui === 19) response.writeHead(500).end('down');
  else response.writeHead(found ? 200 : 404).end(JSON.stringify({ found: found ? [found] : [], notFound: found ? [] : [cui] }));
});

let t: TestApp;
beforeAll(async () => {
  await new Promise<void>((resolve) => anaf.listen(0, '127.0.0.1', resolve));
  t = await createTestApp({ ANAF_PUBLIC_URL: `http://127.0.0.1:${(anaf.address() as AddressInfo).port}` });
});
afterAll(async () => {
  await t.close();
  anaf.close();
  anaf.closeAllConnections();
});

const code = (response: { json(): { error: { code: string } } }) => response.json().error.code;
const person = { county: 'CJ', city: 'Cluj-Napoca', address: 'Str. Exemplu 1, ap. 2' };
const company = { ...person, cui: 'RO14399840', name: 'Firma SRL', regNumber: 'J12/1/2020' };
const seller = { ...company, paysVat: true, vatRate: 21, series: 'bp', nextNumber: 1 };
let series = 0;
const uniqueSeries = () => `T${Date.now().toString(36).slice(-5).toUpperCase()}${++series}`;

async function invoicingClub() {
  const club = await createClub(t, {}, true);
  await club.send('PUT', '/api/club/invoicing', { ...seller, series: uniqueSeries() });
  // Clubs cannot turn it on themselves yet.
  await t.db.update(clubInvoicing).set({ activeSince: new Date() }).where(eq(clubInvoicing.clubId, club.clubId));
  return club;
}

describe('looking up a company', () => {
  it('fills in what the register knows, with today’s letters', async () => {
    const { send } = await t.register();
    expect((await send('GET', '/api/companies/RO14399840')).json()).toEqual({
      cui: '14399840', name: 'DANTE INTERNATIONAL SA', regNumber: 'J2002000372404',
      county: 'B', city: 'Sector 6', address: 'Șos. Virtuții, nr. 148, spatiul E47', paysVat: true,
    });
  });

  it('says whether the number is wrong, unknown, or nobody answers', async () => {
    const { send } = await t.register();
    expect((await send('GET', '/api/companies/14399841')).json().error).toMatchObject({ code: 'validation_failed' });
    expect(code(await send('GET', '/api/companies/27'))).toBe('company_not_found');
    expect(code(await send('GET', '/api/companies/19'))).toBe('company_lookup_failed');
    expect((await t.client().send('GET', '/api/companies/14399840')).statusCode).toBe(401);
  });
});

describe('a player', () => {
  it('saves an address and a company, and only sees their own', async () => {
    const [ana, vlad] = [await t.register(), await t.register()];
    expect((await ana.send('GET', '/api/billing')).json()).toEqual({ person: null, company: null });
    await ana.send('PUT', '/api/billing/company', company);
    const saved = await ana.send('PUT', '/api/billing/person', person);
    expect(saved.json()).toEqual({ person, company: { ...company, cui: '14399840' } });
    expect((await vlad.send('GET', '/api/billing')).json()).toEqual({ person: null, company: null });
    expect((await ana.send('DELETE', '/api/billing/company')).json()).toEqual({ person, company: null });
    expect((await ana.send('PUT', '/api/billing/person', { ...person, county: 'B' })).json().error.fields).toEqual({ city: 'sector_required' });
    expect((await ana.send('GET', '/api/club/invoicing')).statusCode).toBe(403);
  });
});

describe('a club', () => {
  it('saves what will be on its invoices, without turning them on', async () => {
    const club = await createClub(t);
    expect((await club.send('GET', '/api/club/invoicing')).json()).toEqual({ details: null, isActive: false });
    const details = { ...seller, cui: '14399840', series: uniqueSeries() };
    expect((await club.send('PUT', '/api/club/invoicing', { ...details, activeSince: new Date() })).json()).toEqual({ details, isActive: false });
    const withoutVat = await club.send('PUT', '/api/club/invoicing', { ...details, paysVat: false });
    expect(withoutVat.json().details).toMatchObject({ paysVat: false, vatRate: null });
    expect((await club.send('GET', '/api/billing')).statusCode).toBe(403);
  });

  it('cannot share a series with another club of the same company', async () => {
    const [one, two] = [await createClub(t), await createClub(t)];
    const details = { ...seller, series: uniqueSeries() };
    await one.send('PUT', '/api/club/invoicing', details);
    expect(code(await two.send('PUT', '/api/club/invoicing', { ...details, name: 'Altul' }))).toBe('series_taken');
    expect((await one.send('GET', '/api/club/invoicing')).json().details.name).toBe('Firma SRL');
    expect((await two.send('PUT', '/api/club/invoicing', { ...details, series: uniqueSeries() })).statusCode).toBe(200);
  });
});

describe('the buyer', () => {
  const buyers = async (id: string) =>
    (await t.db.select().from(payments).where(eq(payments.bookingId, id)).orderBy(payments.id)).map((row) => [row.kind, row.buyer]);
  const named = (type: string) => expect.objectContaining({ type });

  it('is only asked for where the club gives invoices, and only for online payments', async () => {
    const [plain, club] = [await createClub(t, {}, true), await invoicingClub()];
    const { send } = await t.register();
    expect((await send('GET', `/api/clubs/${plain.clubId}`)).json().club.givesInvoices).toBe(false);
    expect((await send('GET', `/api/clubs/${club.clubId}`)).json().club.givesInvoices).toBe(true);
    const first = await send('POST', '/api/bookings', at(plain.courtId, 18, { payment: 'full' }));
    expect(await buyers(first.json().booking.id)).toEqual([['full', null]]);
    expect((await send('POST', '/api/bookings', at(club.courtId, 18))).statusCode).toBe(201);
    expect(code(await send('POST', '/api/bookings', at(club.courtId, 20, { payment: 'full' })))).toBe('billing_needed');
    // Nothing was reserved for the booking that was refused.
    await send('PUT', '/api/billing/person', person);
    expect(code(await send('POST', '/api/bookings', at(club.courtId, 20, { payment: 'full', billTo: 'company' })))).toBe('billing_needed');
    expect((await send('POST', '/api/bookings', at(club.courtId, 20, { payment: 'full' }))).statusCode).toBe(201);
  });

  it('stays as it was when the payment started, also for the rest taken from the card', async () => {
    const club = await invoicingClub();
    const ana = await t.register({ firstName: 'Ana', lastName: 'Test' });
    await ana.send('PUT', '/api/billing/company', company);
    const { booking, checkoutUrl } = (await ana.send('POST', '/api/bookings', at(club.courtId, 18, { payment: 'split', billTo: 'company' }))).json();
    expect(booking.payment.givesInvoices).toBe(true);
    await ana.send('POST', `/api/simulated-payments/${checkoutUrl.split('/').at(-1)}`, { card: 'works' });
    await ana.send('POST', `/api/bookings/${booking.id}/refresh-payment`);
    await ana.send('PUT', '/api/billing/company', { ...company, name: 'Nume nou SRL' });
    await t.db.update(bookings).set({ paymentDueAt: new Date(Date.now() - 60_000) }).where(eq(bookings.id, booking.id));
    await t.app.payments.tick();
    await t.app.background.idle();
    const asPaid = { type: 'company', ...company, cui: '14399840' };
    expect(await buyers(booking.id)).toEqual([['share', asPaid], ['auto', asPaid]]);
  });

  it('can still be changed by going back before paying', async () => {
    const club = await invoicingClub();
    const ana = await t.register({ firstName: 'Ana', lastName: 'Test' });
    await ana.send('PUT', '/api/billing/person', person);
    await ana.send('PUT', '/api/billing/company', company);
    const { booking, checkoutUrl } = (await ana.send('POST', '/api/bookings', at(club.courtId, 18, { payment: 'split' }))).json();
    await ana.send('POST', `/api/simulated-payments/${checkoutUrl.split('/').at(-1)}`, { card: 'works' });
    await ana.send('POST', `/api/bookings/${booking.id}/refresh-payment`);
    const pay = (billTo: string) => ana.send('POST', `/api/bookings/${booking.id}/pay`, { what: 'rest', billTo });
    const url = (await pay('person')).json().url;
    expect((await pay('company')).json().url).toBe(url);
    expect(await buyers(booking.id)).toEqual([['share', { type: 'person', name: 'Ana Test', ...person }], ['rest', named('company')]]);
    const [rest] = await t.db.select().from(payments).where(and(eq(payments.bookingId, booking.id), eq(payments.kind, 'rest')));
    expect(rest!.status).toBe('pending');
  });
});
