import { readdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ClubInvoice, PlayerInvoice } from '@bookpadel/shared';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bookings, invoiceDocuments, payments, refunds, users } from '../src/db/schema.ts';
import { at, createClub } from './club-helpers.ts';
import { createTestApp, uploadForm, type TestApp } from './helpers.ts';

/** The answer of the real service, with only the parts we read. */
const register: Record<string, object> = {
  14399840: {
    date_generale: { cui: 14399840, denumire: 'DANTE INTERNATIONAL SA', nrRegCom: 'J2002000372404' },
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

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const code = (response: { json(): { error: { code: string } } }) => response.json().error.code;
const person = { county: 'CJ', city: 'Cluj-Napoca', address: null };
const company = { county: 'CJ', city: 'Cluj-Napoca', address: 'Str. Exemplu 1', cui: '14399840', name: 'Firma SRL', regNumber: 'J12/1/2020' };

type Club = Awaited<ReturnType<typeof createClub>>;
type Player = Awaited<ReturnType<typeof newPlayer>>;
async function newPlayer(firstName = 'Ana') {
  const player = await t.register({ firstName, lastName: 'Test' });
  await player.send('PUT', '/api/billing/person', person);
  await player.send('PUT', '/api/billing/company', company);
  return { ...player, id: (await player.user()).id as string };
}
const onlineClub = () => createClub(t, {}, true);
async function settle(player: Player, id: string, url: string) {
  await player.send('POST', `/api/simulated-payments/${url.split('/').at(-1)}`, { card: 'works' });
  await player.send('POST', `/api/bookings/${id}/refresh-payment`);
  await t.app.background.idle();
}
async function book(player: Player, club: Club, payment: string, billTo?: string) {
  const { booking, checkoutUrl } = (await player.send('POST', '/api/bookings', at(club.courtId, 18, { payment, billTo }))).json();
  await settle(player, booking.id, checkoutUrl);
  return booking.id as string;
}
const mine = async (player: Player, id: string): Promise<PlayerInvoice[]> =>
  (await player.send('GET', `/api/invoices?booking=${id}`)).json().invoices;
const ask = async (player: Player, id: string, billTo: string) =>
  player.send('PUT', `/api/invoices/${(await mine(player, id))[0]!.paymentId}`, { billTo });
const list = async (club: Club): Promise<{ todo: ClubInvoice[]; done: ClubInvoice[] }> => (await club.send('GET', '/api/club/invoices')).json();
const issue = (club: Club, { id, version }: ClubInvoice, number: string) => club.send('PUT', `/api/club/invoices/${id}`, { number, version });
const mailsTo = (email: string) => t.mails.filter((mail) => mail.to === email).map((mail) => mail.subject);
async function tick() {
  await t.app.invoices.tick();
  await t.app.background.idle();
}
/** As if this much time had gone by since the club was last told. */
async function wait(bookingId: string, ms: number) {
  const [payment] = await t.db.select().from(payments).where(eq(payments.bookingId, bookingId));
  if (!payment?.invoiceAskedAt) return;
  await t.db.update(payments).set({ invoiceAskedAt: new Date(payment.invoiceAskedAt.getTime() - ms) }).where(eq(payments.id, payment.id));
}
const invoiceMails = (club: Club) => mailsTo(club.email).filter((subject) => /factur|storno/.test(subject));
async function askedClub() {
  const club = await onlineClub();
  const ana = await newPlayer();
  const id = await book(ana, club, 'full', 'company');
  await tick();
  expect(invoiceMails(club)).toEqual([ASKED]);
  return { club, ana, id };
}
const ASKED = 'factură de 240 lei pentru Firma SRL';
const REMINDER = `Reamintire: ${ASKED}`;
const WITHDRAWN = `Cerere retrasă: ${ASKED}`;
const CHANGED_TO_ANA = 'Cerere schimbată: factură de 240 lei pentru Ana Test';

describe('details for invoices', () => {
  it('are filled in from the company register, with today’s letters', async () => {
    const { send } = await t.register();
    expect((await send('GET', '/api/billing/companies/RO14399840')).json()).toEqual({
      cui: '14399840', name: 'DANTE INTERNATIONAL SA', regNumber: 'J2002000372404',
      county: 'B', city: 'Sector 6', address: 'Șos. Virtuții, nr. 148, spatiul E47',
    });
    expect(code(await send('GET', '/api/billing/companies/14399841'))).toBe('validation_failed');
    expect(code(await send('GET', '/api/billing/companies/27'))).toBe('company_not_found');
    expect(code(await send('GET', '/api/billing/companies/19'))).toBe('company_lookup_failed');
    expect((await t.client().send('GET', '/api/billing/companies/14399840')).statusCode).toBe(401);
  });

  it('belong to one player', async () => {
    const [ana, vlad] = [await newPlayer(), await t.register()];
    expect((await ana.send('GET', '/api/billing')).json()).toEqual({ person, company });
    expect((await vlad.send('GET', '/api/billing')).json()).toEqual({ person: null, company: null });
    expect((await ana.send('DELETE', '/api/billing/company')).json()).toEqual({ person, company: null });
  });
});

describe('asking for an invoice', () => {
  it('is a choice, and needs the details only then', async () => {
    const club = await onlineClub();
    const ana = await t.register();
    const start = (billTo?: string) => ana.send('POST', '/api/bookings', at(club.courtId, 18, { payment: 'full', billTo }));
    expect(code(await start('person'))).toBe('billing_needed');
    expect((await start()).statusCode).toBe(201);
    await tick();
    expect((await list(club)).todo).toEqual([]);
  });

  it('reaches the club once it is paid, with one email and one reminder', async () => {
    const club = await onlineClub();
    const ana = await newPlayer();
    const { booking, checkoutUrl } = (await ana.send('POST', '/api/bookings', at(club.courtId, 18, { payment: 'full', billTo: 'company' }))).json();
    await tick();
    expect((await list(club)).todo).toEqual([]);
    await settle(ana, booking.id, checkoutUrl);
    for (let i = 0; i < 3; i++) await tick();
    expect((await list(club)).todo).toMatchObject([
      { kind: 'invoice', amount: 24_000, buyer: { type: 'company', ...company }, booking: { date: booking.date, start: 1080, duration: 90, courtName: 'Terenul 1' }, document: null },
    ]);
    const about = () => mailsTo(club.email).filter((subject) => subject.includes('factură'));
    expect(about()).toEqual(['factură de 240 lei pentru Firma SRL']);
    await t.db.update(payments).set({ invoiceAskedAt: new Date(Date.now() - 4 * DAY_MS) }).where(eq(payments.bookingId, booking.id));
    for (let i = 0; i < 3; i++) await tick();
    expect(about()).toEqual(['factură de 240 lei pentru Firma SRL', 'Reamintire: factură de 240 lei pentru Firma SRL']);
  });

  it('works afterwards too, for 30 days, and can be changed or taken back', async () => {
    const club = await onlineClub();
    const ana = await newPlayer();
    const id = await book(ana, club, 'full');
    expect(await mine(ana, id)).toMatchObject([{ amount: 24_000, buyer: null, canAsk: true, documents: [] }]);
    expect((await ask(ana, id, 'person')).json().invoices[0].buyer).toEqual({ type: 'person', name: 'Ana Test', ...person });
    expect((await list(club)).todo).toHaveLength(1);
    await ask(ana, id, 'none');
    expect((await list(club)).todo).toEqual([]);
    await t.db.update(payments).set({ paidAt: new Date(Date.now() - 31 * DAY_MS) }).where(eq(payments.bookingId, id));
    expect((await mine(ana, id))[0]!.canAsk).toBe(false);
    expect(code(await ask(ana, id, 'person'))).toBe('invoice_too_late');
  });

  it('is separate for everyone who pays, and the rest from the card follows the organiser', async () => {
    const club = await onlineClub();
    const [ana, vlad] = [await newPlayer('Ana'), await newPlayer('Vlad')];
    const id = await book(ana, club, 'split', 'company');
    await ana.send('POST', `/api/matches/${id}/invites`, { userIds: [vlad.id] });
    await vlad.send('POST', `/api/matches/${id}/respond`, { accept: true });
    await settle(vlad, id, (await vlad.send('POST', `/api/bookings/${id}/pay`, { what: 'share', billTo: 'person' })).json().url);
    // Changing the profile does not change what was asked.
    await ana.send('PUT', '/api/billing/company', { ...company, name: 'Nume nou SRL' });
    await t.db.update(bookings).set({ paymentDueAt: new Date(Date.now() - 60_000) }).where(eq(bookings.id, id));
    await t.app.payments.tick();
    await t.app.background.idle();
    expect((await list(club)).todo.map((item) => [item.amount, item.buyer.name])).toEqual([
      [6_000, 'Firma SRL'], [6_000, 'Vlad Test'], [12_000, 'Firma SRL'],
    ]);
    expect((await mine(vlad, id)).map((item) => item.amount)).toEqual([6_000]);
  });
});

describe('a request that changes', () => {
  it('is sent to the club again, once', async () => {
    const { club, ana, id } = await askedClub();
    await wait(id, HOUR_MS);
    await ask(ana, id, 'person');
    for (let i = 0; i < 3; i++) await tick();
    expect(invoiceMails(club)).toEqual([ASKED, CHANGED_TO_ANA]);
  });

  it('is sent again when only the address changed', async () => {
    const { club, ana, id } = await askedClub();
    await wait(id, HOUR_MS);
    await ana.send('PUT', '/api/billing/company', { ...company, address: 'Str. Nouă 2' });
    // Changing the profile alone changes no request.
    await tick();
    expect(invoiceMails(club)).toEqual([ASKED]);
    await ask(ana, id, 'company');
    await tick();
    expect(invoiceMails(club)).toEqual([ASKED, `Cerere schimbată: ${ASKED}`]);
  });

  it('is not sent again when nothing changed', async () => {
    const { club, ana, id } = await askedClub();
    await wait(id, HOUR_MS);
    await ask(ana, id, 'company');
    await tick();
    expect(invoiceMails(club)).toEqual([ASKED]);
  });

  it('is not sent again for a person without a street', async () => {
    const club = await onlineClub();
    const ana = await newPlayer();
    const id = await book(ana, club, 'full', 'person');
    await tick();
    await wait(id, HOUR_MS);
    await ask(ana, id, 'person');
    await tick();
    expect(invoiceMails(club)).toEqual(['factură de 240 lei pentru Ana Test']);
  });

  it('tells the club when it is taken back, without a reminder later', async () => {
    const { club, ana, id } = await askedClub();
    await wait(id, HOUR_MS);
    await ask(ana, id, 'none');
    for (let i = 0; i < 3; i++) await tick();
    await wait(id, 4 * DAY_MS);
    await tick();
    expect(invoiceMails(club)).toEqual([ASKED, WITHDRAWN]);
  });

  it('is asked as new after it was taken back', async () => {
    const { club, ana, id } = await askedClub();
    await wait(id, HOUR_MS);
    await ask(ana, id, 'none');
    await tick();
    await ask(ana, id, 'company');
    await tick();
    expect(invoiceMails(club)).toEqual([ASKED, WITHDRAWN]);
    await wait(id, HOUR_MS);
    await tick();
    expect(invoiceMails(club)).toEqual([ASKED, WITHDRAWN, ASKED]);
  });

  it('gives at most one email an hour, about where it ended', async () => {
    const { club, ana, id } = await askedClub();
    for (const billTo of ['none', 'company', 'none', 'person', 'company', 'none', 'person']) {
      await ask(ana, id, billTo);
      await tick();
    }
    // The page is never behind.
    expect((await list(club)).todo).toMatchObject([{ buyer: { name: 'Ana Test' } }]);
    await wait(id, HOUR_MS - 60_000);
    await tick();
    expect(invoiceMails(club)).toEqual([ASKED]);
    await wait(id, 60_000);
    for (let i = 0; i < 3; i++) await tick();
    expect(invoiceMails(club)).toEqual([ASKED, CHANGED_TO_ANA]);
  });

  it('needs no email when it ends where it started', async () => {
    const { club, ana, id } = await askedClub();
    await ask(ana, id, 'person');
    await ask(ana, id, 'none');
    await ask(ana, id, 'company');
    await wait(id, HOUR_MS);
    await tick();
    expect(invoiceMails(club)).toEqual([ASKED]);
  });

  it('needs no email when it was taken back before the club heard of it', async () => {
    const club = await onlineClub();
    const ana = await newPlayer();
    const id = await book(ana, club, 'full', 'company');
    await ask(ana, id, 'none');
    await tick();
    expect(invoiceMails(club)).toEqual([]);
  });

  it('gets its own reminder, 3 days after the change', async () => {
    const { club, ana, id } = await askedClub();
    await wait(id, 4 * DAY_MS);
    await tick();
    await ask(ana, id, 'person');
    await tick();
    expect(invoiceMails(club)).toEqual([ASKED, REMINDER, CHANGED_TO_ANA]);
    await wait(id, 4 * DAY_MS);
    for (let i = 0; i < 2; i++) await tick();
    expect(invoiceMails(club)).toEqual([ASKED, REMINDER, CHANGED_TO_ANA, 'Reamintire: factură de 240 lei pentru Ana Test']);
  });

  it('needs no email when the money is back', async () => {
    const { club, ana, id } = await askedClub();
    await ask(ana, id, 'none');
    await ana.send('POST', `/api/bookings/${id}/cancel`);
    await wait(id, HOUR_MS);
    await tick();
    expect(invoiceMails(club)).toEqual([ASKED]);
  });

  it('needs no email when the club has made the invoice from the page', async () => {
    const { club, ana, id } = await askedClub();
    await ask(ana, id, 'person');
    await issue(club, (await list(club)).todo[0]!, '1');
    await wait(id, HOUR_MS);
    await tick();
    expect(invoiceMails(club)).toEqual([ASKED]);
  });

  it('is told in the language of the club', async () => {
    const club = await onlineClub();
    const ana = await newPlayer();
    await t.db.update(users).set({ locale: 'en' }).where(eq(users.email, club.email));
    const id = await book(ana, club, 'full', 'company');
    await tick();
    await wait(id, HOUR_MS);
    await ask(ana, id, 'person');
    await tick();
    await wait(id, HOUR_MS);
    await ask(ana, id, 'none');
    await tick();
    expect(mailsTo(club.email).filter((subject) => subject.includes('invoice'))).toEqual([
      'invoice of 240 lei for Firma SRL', 'Request changed: invoice of 240 lei for Ana Test', 'Request withdrawn: invoice of 240 lei for Ana Test',
    ]);
  });
});

describe('the check for emails', () => {
  afterEach(() => vi.restoreAllMocks());

  /** Runs the check and does `meanwhile` after it found what to send, before it sends it. */
  async function tickWhile(id: string, meanwhile: () => Promise<unknown>) {
    const invoices = t.app.invoices as unknown as { tellClub(item: { booking: { id: string } }): Promise<void> };
    const tell = invoices.tellClub.bind(invoices);
    let found = false;
    vi.spyOn(invoices, 'tellClub').mockImplementation(async (item) => {
      if (item.booking.id === id) {
        found = true;
        await meanwhile();
      }
      await tell(item);
    });
    await tick();
    expect(found).toBe(true);
  }

  it('does not remind of an invoice that was made meanwhile', async () => {
    const { club, id } = await askedClub();
    await wait(id, 4 * DAY_MS);
    await tickWhile(id, async () => issue(club, (await list(club)).todo[0]!, '1'));
    expect(invoiceMails(club)).toEqual([ASKED]);
  });

  it('does not remind of a request that was taken back meanwhile', async () => {
    const { club, ana, id } = await askedClub();
    await wait(id, 4 * DAY_MS);
    await tickWhile(id, () => ask(ana, id, 'none'));
    expect(invoiceMails(club)).toEqual([ASKED, WITHDRAWN]);
  });

  it('names the buyer of that moment', async () => {
    const { club, ana, id } = await askedClub();
    await wait(id, 4 * DAY_MS);
    await tickWhile(id, () => ask(ana, id, 'person'));
    expect(invoiceMails(club)).toEqual([ASKED, CHANGED_TO_ANA]);
  });

  it('does not ask for money that went back meanwhile', async () => {
    const club = await onlineClub();
    const ana = await newPlayer();
    const id = await book(ana, club, 'full', 'company');
    await tickWhile(id, () => ana.send('POST', `/api/bookings/${id}/cancel`));
    expect(invoiceMails(club)).toEqual([]);
  });

  it('names the amount of that moment', async () => {
    const { club, id } = await askedClub();
    await wait(id, 4 * DAY_MS);
    const [item] = (await list(club)).todo;
    await tickWhile(id, () => t.db.insert(refunds).values({ paymentId: item!.id, amount: 10_000, status: 'done' }));
    expect(invoiceMails(club)).toEqual([ASKED, 'Reamintire: factură de 140 lei pentru Firma SRL']);
  });

  it('does not ask for a credit note that was made meanwhile', async () => {
    const { club, ana, id } = await askedClub();
    await issue(club, (await list(club)).todo[0]!, '1');
    await ana.send('POST', `/api/bookings/${id}/cancel`);
    await tickWhile(id, async () => issue(club, (await list(club)).todo[0]!, '2'));
    expect(invoiceMails(club)).toEqual([ASKED]);
  });

  it('waits for an invoice that is just being saved', async () => {
    const { club, id } = await askedClub();
    await wait(id, 4 * DAY_MS);
    const [item] = (await list(club)).todo;
    let saving!: Promise<void>;
    await tickWhile(id, async () => {
      let locked!: () => void;
      const hasLock = new Promise<void>((resolve) => (locked = resolve));
      saving = t.db.transaction(async (tx) => {
        await tx.select().from(bookings).where(eq(bookings.id, id)).for('update');
        locked();
        await new Promise((resolve) => setTimeout(resolve, 500));
        await tx.insert(invoiceDocuments).values({ subjectId: item!.id, paymentId: item!.id, kind: 'invoice', amount: item!.amount, number: '1' });
      });
      await hasLock;
    });
    await saving;
    expect(invoiceMails(club)).toEqual([ASKED]);
  });

  it('sends one email when it runs twice at once', async () => {
    const { club, ana, id } = await askedClub();
    await wait(id, HOUR_MS);
    await ask(ana, id, 'person');
    const invoices = t.app.invoices as unknown as { tellClub(item: { booking: { id: string } }): Promise<void> };
    const tell = invoices.tellClub.bind(invoices);
    vi.spyOn(invoices, 'tellClub').mockImplementation(async (item) => void (await Promise.all([1, 2, 3, 4].map(() => tell(item)))));
    await tick();
    expect(invoiceMails(club)).toEqual([ASKED, CHANGED_TO_ANA]);
  });
});

describe('a club', () => {
  it('says what it made, and the player hears about it once', async () => {
    const club = await onlineClub();
    const ana = await newPlayer();
    const id = await book(ana, club, 'full', 'company');
    const [item] = (await list(club)).todo;
    const after = (await issue(club, item!, 'BP 12')).json();
    expect(after.todo).toEqual([]);
    expect(after.done).toMatchObject([{ id: item!.id, document: { kind: 'invoice', number: 'BP 12', hasFile: false } }]);
    // Correcting a typo.
    await issue(club, item!, 'BP 13');
    await t.app.background.idle();
    expect(mailsTo(ana.email).filter((subject) => subject.startsWith('Factura ta'))).toEqual([`Factura ta de la ${club.name}: BP 12`]);
    expect((await ana.send('GET', '/api/inbox/notifications')).json().notifications[0]).toMatchObject({ type: 'invoice_issued', amount: 24_000 });
    expect(await mine(ana, id)).toMatchObject([{ canAsk: false, documents: [{ number: 'BP 13' }] }]);
    expect(code(await ask(ana, id, 'person'))).toBe('invoice_issued');
  });

  it('cannot confirm something that changed after it looked', async () => {
    const club = await onlineClub();
    const ana = await newPlayer();
    const id = await book(ana, club, 'full', 'company');
    const [seen] = (await list(club)).todo;
    await ask(ana, id, 'person');
    expect(code(await issue(club, seen!, '1'))).toBe('invoice_changed');
    expect((await issue(club, (await list(club)).todo[0]!, '1')).statusCode).toBe(200);
  });

  it('attaches a PDF that only the two of them can download', async () => {
    const [club, other] = [await onlineClub(), await onlineClub()];
    const [ana, spy] = [await newPlayer(), await newPlayer('Spion')];
    const id = await book(ana, club, 'full', 'company');
    const [item] = (await list(club)).todo;
    const upload = (who: Club, content: string | Buffer) => {
      const { payload, headers } = uploadForm(Buffer.from(content));
      return who.send('PUT', `/api/club/invoices/${item!.id}/file`, payload, headers);
    };
    expect((await upload(club, '%PDF-1.7 early')).statusCode).toBe(404);
    await issue(club, item!, 'BP/1 "x"');
    expect(code(await upload(club, '<html>'))).toBe('pdf_invalid');
    expect(code(await upload(club, Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(5 * 1024 * 1024)])))).toBe('pdf_too_large');
    expect((await upload(other, '%PDF-1.7 theirs')).statusCode).toBe(404);
    await upload(club, '%PDF-1.7 first');
    expect((await upload(club, '%PDF-1.7 second')).json().done[0].document.hasFile).toBe(true);
    expect(await readdir(t.privateDir)).toHaveLength(1);

    const document = (await mine(ana, id))[0]!.documents[0]!;
    const file = await ana.send('GET', `/api/invoices/${document.id}/file`);
    expect(file.body).toBe('%PDF-1.7 second');
    expect(file.headers).toMatchObject({
      'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="factura-BP-1-x-.pdf"',
      'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
    });
    expect((await club.send('GET', `/api/club/invoices/${document.id}/file`)).statusCode).toBe(200);
    expect((await spy.send('GET', `/api/invoices/${document.id}/file`)).statusCode).toBe(404);
    expect((await other.send('GET', `/api/club/invoices/${document.id}/file`)).statusCode).toBe(404);
    expect((await t.client().send('GET', `/api/invoices/${document.id}/file`)).statusCode).toBe(401);
    const [name] = await readdir(t.privateDir);
    expect((await t.client().send('GET', `/api/uploads/${name}`)).statusCode).toBe(404);
  });

  it('sees only its own requests, and players only their own payments', async () => {
    const [club, other] = [await onlineClub(), await onlineClub()];
    const [ana, spy] = [await newPlayer(), await newPlayer('Spion')];
    const id = await book(ana, club, 'full', 'company');
    const [item] = (await list(club)).todo;
    expect((await list(other)).todo).toEqual([]);
    expect((await issue(other, item!, '1')).statusCode).toBe(404);
    expect(await mine(spy, id)).toEqual([]);
    expect((await spy.send('PUT', `/api/invoices/${item!.id}`, { billTo: 'person' })).statusCode).toBe(404);
    expect((await ana.send('GET', '/api/club/invoices')).statusCode).toBe(403);
  });
});

describe('money that goes back', () => {
  it('before the invoice: nothing to make any more', async () => {
    const club = await onlineClub();
    const ana = await newPlayer();
    const id = await book(ana, club, 'full', 'company');
    const [seen] = (await list(club)).todo;
    await ana.send('POST', `/api/bookings/${id}/cancel`);
    await t.app.background.idle();
    expect((await list(club)).todo).toEqual([]);
    expect((await issue(club, seen!, '1')).statusCode).toBe(404);
    expect(await mine(ana, id)).toMatchObject([{ amount: 0, canAsk: false }]);
  });

  it('before the invoice, in part: the invoice is for what is left', async () => {
    const club = await onlineClub();
    const ana = await newPlayer();
    const id = await book(ana, club, 'full', 'company');
    const [seen] = (await list(club)).todo;
    await t.db.insert(refunds).values({ paymentId: seen!.id, amount: 10_000, status: 'done' });
    expect(code(await issue(club, seen!, '1'))).toBe('invoice_changed');
    const [item] = (await list(club)).todo;
    expect(item!.amount).toBe(14_000);
    const after = (await issue(club, item!, '1')).json();
    expect(after).toMatchObject({ todo: [], done: [{ amount: 14_000 }] });
    // The rest later needs a credit note, what was already taken off does not.
    await ana.send('POST', `/api/bookings/${id}/cancel`);
    await t.app.background.idle();
    expect((await list(club)).todo).toMatchObject([{ kind: 'credit_note', amount: 14_000, invoiceNumber: '1' }]);
  });

  it('also when the refund failed: the club still owes it', async () => {
    const club = await onlineClub();
    const ana = await newPlayer();
    const id = await book(ana, club, 'full', 'company');
    const [seen] = (await list(club)).todo;
    await t.db.insert(refunds).values({ paymentId: seen!.id, amount: 10_000, status: 'failed' });
    const [item] = (await list(club)).todo;
    expect(item!.amount).toBe(14_000);
    expect((await mine(ana, id))[0]!.amount).toBe(14_000);
    await issue(club, item!, '1');
    await t.db.insert(refunds).values({ paymentId: seen!.id, amount: 5_000, status: 'failed' });
    expect((await list(club)).todo).toMatchObject([{ kind: 'credit_note', amount: 5_000 }]);
  });

  it('after the invoice: a credit note, asked for and confirmed in the same way', async () => {
    const club = await onlineClub();
    const ana = await newPlayer();
    const id = await book(ana, club, 'full', 'company');
    await tick();
    await issue(club, (await list(club)).todo[0]!, 'BP 1');
    await ana.send('POST', `/api/bookings/${id}/cancel`);
    for (let i = 0; i < 2; i++) await tick();
    expect(mailsTo(club.email).filter((subject) => subject.includes('storno'))).toEqual(['storno de 240 lei pentru Firma SRL']);
    const [note] = (await list(club)).todo;
    expect(note).toMatchObject({ kind: 'credit_note', amount: 24_000, buyer: { name: 'Firma SRL' }, invoiceNumber: 'BP 1' });
    const after = (await issue(club, note!, 'BP 2')).json();
    expect(after.todo).toEqual([]);
    expect(after.done).toMatchObject([{ kind: 'credit_note', amount: 24_000 }, { kind: 'invoice', amount: 24_000 }]);
    expect((await mine(ana, id))[0]!.documents.map((document) => [document.kind, document.number])).toEqual([['invoice', 'BP 1'], ['credit_note', 'BP 2']]);
  });
});
