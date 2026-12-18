import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  accountDeletions,
  barredAddresses,
  bookingPlayers,
  bookings,
  conversations,
  deletedIdentities,
  invoiceDocuments,
  messages,
  payments,
  refunds,
  reports,
  users,
} from '../src/db/schema.ts';
import { documentsKeptUntil } from '../src/modules/deletion/periods.ts';
import { at, createClub } from './club-helpers.ts';
import { createTestApp, PASSWORD, uploadForm, type TestApp } from './helpers.ts';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const DAY_MS = 24 * 60 * 60 * 1000;
const idle = () => t.app.background.idle();
const run = (now = new Date()) => t.app.retention.run(now);
const inDays = (days: number, from = new Date()) => new Date(from.getTime() + days * DAY_MS);
function inYears(years: number, from = new Date()) {
  const then = new Date(from);
  then.setUTCFullYear(then.getUTCFullYear() + years);
  return then;
}

let counter = 0;
const letters = () => [...String(++counter).padStart(4, '0')].map((digit) => 'bcdfghjklm'[Number(digit)]).join('');
type Player = Awaited<ReturnType<typeof newPlayer>>;
async function newPlayer() {
  const player = await t.register({ firstName: `Rt${letters()}`, lastName: 'Pastrat' });
  return { ...player, id: (await player.user()).id as string };
}
async function remove(player: Player, deleteMessages = false) {
  const { version } = (await player.send('GET', '/api/me/deletion')).json();
  expect((await player.send('POST', '/api/me/deletion', { password: PASSWORD, version, deleteMessages })).statusCode).toBe(204);
  await idle();
  await t.db
    .update(accountDeletions)
    .set({ deletedAt: new Date(Date.now() - 3 * 60_000), nextStepAt: new Date(Date.now() - 1000) })
    .where(eq(accountDeletions.userId, player.id));
  await t.app.deletion.tick();
  await idle();
}
async function write(from: Player, to: Player, body: string) {
  return (await from.send('POST', `/api/conversations/with/${to.id}`, { body })).json().message.conversationId as string;
}
const bodies = async (conversationId: string) =>
  (await t.db.select().from(messages).where(eq(messages.conversationId, conversationId))).filter((m) => !m.event).map((m) => m.body);
const exists = async (conversationId: string) =>
  (await t.db.select().from(conversations).where(eq(conversations.id, conversationId))).length > 0;
const identity = async (player: Player) =>
  (await t.db.select().from(deletedIdentities).where(eq(deletedIdentities.userId, player.id)))[0];
const paymentsOf = (player: Player) => t.db.select().from(payments).where(eq(payments.payerId, player.id));

/** Played and fully paid online, two hours ago. */
async function playedAndPaid({ invoice = false } = {}) {
  const [player, club] = [await newPlayer(), await createClub(t, {}, true)];
  if (invoice) await player.send('PUT', '/api/billing/person', { county: 'CJ', city: 'Cluj-Napoca', address: '' });
  const body = at(club.courtId, 18, { payment: 'full', billTo: invoice ? 'person' : 'none' });
  const { booking, checkoutUrl } = (await player.send('POST', '/api/bookings', body)).json();
  await player.send('POST', `/api/simulated-payments/${checkoutUrl.split('/').at(-1)}`, { card: 'works' });
  await player.send('POST', `/api/bookings/${booking.id}/refresh-payment`);
  await idle();
  const endsAt = new Date(Date.now() - 30 * 60_000);
  await t.db.update(bookings).set({ startsAt: new Date(endsAt.getTime() - 90 * 60_000), endsAt }).where(eq(bookings.id, booking.id));
  return { player, club, id: booking.id as string, endsAt };
}

describe('messages', () => {
  it('hidden ones are erased after 30 days, and stay marked', async () => {
    const [me, other] = [await newPlayer(), await newPlayer()];
    const id = await write(me, other, 'HIDDEN');
    await remove(me, true);
    await run(inDays(29));
    expect(await bodies(id)).toEqual(['HIDDEN']);
    await run(inDays(31));
    expect(await bodies(id)).toEqual(['']);
    expect((await other.send('GET', `/api/conversations/${id}/messages`)).json().messages).toMatchObject([{ isDeleted: true }]);
  });

  it('others stay for as long as the other one has an account', async () => {
    const [me, other] = [await newPlayer(), await newPlayer()];
    const id = await write(me, other, 'KEPT');
    await remove(me);
    await run(inYears(40));
    expect(await bodies(id)).toEqual(['KEPT']);
  });

  it('someone suspended still has an account', async () => {
    const [me, other] = [await newPlayer(), await newPlayer()];
    const id = await write(me, other, 'KEPT');
    await t.db.update(users).set({ status: 'suspended' }).where(eq(users.id, other.id));
    await remove(me);
    await run();
    expect(await bodies(id)).toEqual(['KEPT']);
  });

  it('go when the last one in the conversation deleted their account', async () => {
    const [me, other, untouched] = [await newPlayer(), await newPlayer(), await newPlayer()];
    const id = await write(me, other, 'LAST');
    const unrelated = await write(untouched, await newPlayer(), 'UNRELATED');
    await remove(me);
    await run();
    expect(await exists(id)).toBe(true);
    await remove(other);
    await run();
    expect(await exists(id)).toBe(false);
    expect(await bodies(unrelated)).toEqual(['UNRELATED']);
  });

  it('of a match go with the last one in it, except of who left earlier', async () => {
    const [organiser, left] = [await newPlayer(), await newPlayer()];
    const club = await createClub(t);
    const { id } = (await organiser.send('POST', '/api/bookings', at(club.courtId, 18))).json().booking;
    await organiser.send('POST', `/api/matches/${id}/invites`, { userIds: [left.id] });
    await left.send('POST', `/api/matches/${id}/respond`, { accept: true });
    await idle();
    const [room] = await t.db.select().from(conversations).where(eq(conversations.bookingId, id));
    await organiser.send('POST', `/api/conversations/${room!.id}/messages`, { body: 'ORGANISER' });
    await left.send('POST', `/api/conversations/${room!.id}/messages`, { body: 'LEFT-EARLIER' });
    await left.send('POST', `/api/matches/${id}/leave`);
    await idle();
    await remove(organiser);
    await run();
    expect(await bodies(room!.id)).toEqual(['LEFT-EARLIER']);
    expect(await exists(room!.id)).toBe(true);
  });

  it('a request that was turned down waits 30 days for a report', async () => {
    const [me, other] = [await newPlayer(), await newPlayer()];
    const id = await write(me, other, 'DECLINED');
    await other.send('POST', `/api/conversations/${id}/request`, { accept: false });
    await remove(me);
    await run(inDays(29));
    expect(await exists(id)).toBe(true);
    await run(inDays(31));
    expect(await exists(id)).toBe(false);
  });

  it('a request nobody answered stays, for a report', async () => {
    const [me, other] = [await newPlayer(), await newPlayer()];
    const id = await write(me, other, 'UNANSWERED');
    await remove(me);
    await run(inYears(10));
    expect(await bodies(id)).toEqual(['UNANSWERED']);
  });
});

describe('who paid', () => {
  it('is kept 3 years after the last match, payment or refund', async () => {
    const { player } = await playedAndPaid();
    await remove(player);
    await run(inDays(-2, inYears(3)));
    expect(await identity(player)).toBeDefined();
    await run(inDays(2, inYears(3)));
    expect(await identity(player)).toBeUndefined();
  });

  it('counts from a later refund', async () => {
    const { player } = await playedAndPaid();
    const [payment] = await paymentsOf(player);
    await t.db.insert(refunds).values({ paymentId: payment!.id, amount: 1_000, status: 'done', createdAt: inDays(60) });
    await remove(player);
    await run(inDays(30, inYears(3)));
    expect(await identity(player)).toBeDefined();
    await run(inDays(62, inYears(3)));
    expect(await identity(player)).toBeUndefined();
  });

  it('stays while money still moves', async () => {
    const { player } = await playedAndPaid();
    const [payment] = await paymentsOf(player);
    await remove(player);
    await t.db.insert(refunds).values({ paymentId: payment!.id, amount: 1_000, nextAttemptAt: inYears(50) });
    await run(inYears(4));
    expect(await identity(player)).toBeDefined();
  });
});

describe('payments and invoices', () => {
  it.each([
    ['2026-01-01T00:30:00+02:00', '2032-07-01T00:00:00+03:00'],
    ['2026-12-31T23:30:00+02:00', '2032-07-01T00:00:00+03:00'],
    ['2027-01-01T00:30:00+02:00', '2033-07-01T00:00:00+03:00'],
  ])('of %s are kept until %s', (moment, until) => {
    expect(documentsKeptUntil(new Date(moment)).toISOString()).toBe(new Date(until).toISOString());
  });

  it('go after 5 years from 1 July of the next year, with the PDF', async () => {
    const { player, club, id } = await playedAndPaid({ invoice: true });
    const [invoice] = (await club.send('GET', '/api/club/invoices')).json().todo;
    await club.send('PUT', `/api/club/invoices/${invoice.id}`, { number: 'RET-1', version: invoice.version });
    const form = uploadForm(Buffer.from('%PDF-1.4 kept'));
    await club.send('PUT', `/api/club/invoices/${invoice.id}/file`, form.payload, form.headers);
    const [document] = await t.db.select().from(invoiceDocuments).where(eq(invoiceDocuments.subjectId, invoice.id));
    await remove(player);

    const until = documentsKeptUntil(new Date());
    await run(inDays(-1, until));
    expect(await paymentsOf(player)).toMatchObject([{ buyer: { name: expect.any(String) } }]);
    await expect(access(join(t.privateDir, document!.file!))).resolves.toBeUndefined();

    await run(inDays(1, until));
    expect(await paymentsOf(player)).toEqual([]);
    expect(await t.db.select().from(invoiceDocuments).where(eq(invoiceDocuments.subjectId, invoice.id))).toEqual([]);
    await expect(access(join(t.privateDir, document!.file!))).rejects.toThrow();
    const [booking] = await t.db.select().from(bookings).where(eq(bookings.id, id));
    expect(booking).toMatchObject({ price: null, paymentState: 'settled' });
    expect((await club.send('GET', '/api/club/payments')).statusCode).toBe(200);
  });

  it('a match of others does not then look unpaid', async () => {
    const { player, id } = await playedAndPaid();
    const other = await newPlayer();
    await t.db.insert(bookingPlayers).values({ bookingId: id, userId: other.id, status: 'joined' });
    await remove(player);
    await run(inDays(1, documentsKeptUntil(new Date())));
    expect((await other.send('GET', `/api/bookings/${id}`)).json().booking).toMatchObject({
      price: null,
      payment: { outstanding: 0, myShare: 0, rest: 0 },
    });
  });

  it('wait until the saved cards are gone, which needs the account', async () => {
    const { player } = await playedAndPaid();
    await remove(player);
    await t.db.update(accountDeletions).set({ completedAt: null }).where(eq(accountDeletions.userId, player.id));
    await run(inYears(8));
    expect(await paymentsOf(player)).toHaveLength(1);
  });

  it('of who still has an account are never touched', async () => {
    const { player, id } = await playedAndPaid({ invoice: true });
    await run(inYears(20));
    expect(await paymentsOf(player)).toMatchObject([{ bookingId: id, buyer: { name: expect.any(String) } }]);
    const [booking] = await t.db.select().from(bookings).where(eq(bookings.id, id));
    expect(booking!.price).toBe(24_000);
  });

  it('details for an invoice that will not be made go at once', async () => {
    const { player } = await playedAndPaid({ invoice: true });
    const [payment] = await paymentsOf(player);
    await t.db.insert(refunds).values({ paymentId: payment!.id, amount: payment!.amount, status: 'done' });
    await remove(player);
    await run();
    expect(await paymentsOf(player)).toMatchObject([{ buyer: null, invoiceToldBuyer: null }]);
  });

  it('details for one still to be made stay', async () => {
    const { player } = await playedAndPaid({ invoice: true });
    await remove(player);
    await run();
    expect((await paymentsOf(player))[0]!.buyer).not.toBeNull();
  });
});

describe('reports', () => {
  it('about or by someone deleted go 6 months after they are closed', async () => {
    const [me, other, third] = [await newPlayer(), await newPlayer(), await newPlayer()];
    await other.send('POST', `/api/players/${me.id}/report`, { reason: 'abuse', details: '' });
    await me.send('POST', `/api/players/${other.id}/report`, { reason: 'spam', details: '' });
    await other.send('POST', `/api/players/${third.id}/report`, { reason: 'fake', details: '' });
    await remove(me);
    const closedAt = new Date();
    await t.db.update(reports).set({ closedAt }).where(eq(reports.reportedId, me.id));
    await t.db.update(reports).set({ closedAt }).where(eq(reports.reportedId, third.id));

    await run(inDays(170));
    expect(await t.db.select().from(reports).where(eq(reports.reportedId, me.id))).toHaveLength(1);
    await run(inDays(190));
    expect(await t.db.select().from(reports).where(eq(reports.reportedId, me.id))).toEqual([]);
    // Open, and not about anyone deleted.
    expect(await t.db.select().from(reports).where(eq(reports.reporterId, me.id))).toHaveLength(1);
    expect(await t.db.select().from(reports).where(eq(reports.reportedId, third.id))).toHaveLength(1);
  });
});

describe('proofs and barred addresses', () => {
  it('a proof of deletion is kept 3 years', async () => {
    const me = await newPlayer();
    await remove(me);
    const proof = () => t.db.select().from(accountDeletions).where(eq(accountDeletions.userId, me.id));
    await run(inDays(-2, inYears(3)));
    expect(await proof()).toHaveLength(1);
    await run(inDays(2, inYears(3)));
    expect(await proof()).toEqual([]);
    expect((await t.db.select().from(users).where(eq(users.id, me.id)))[0]!.status).toBe('deleted');
  });

  it('a barred address is forgotten when its time is over', async () => {
    const until = inDays(10);
    const emailHash = `hash-${Date.now()}`;
    await t.db.insert(barredAddresses).values({ emailHash, since: new Date(), until });
    const row = () => t.db.select().from(barredAddresses).where(and(eq(barredAddresses.emailHash, emailHash)));
    await run(inDays(9));
    expect(await row()).toHaveLength(1);
    await run(inDays(11));
    expect(await row()).toEqual([]);
  });
});
