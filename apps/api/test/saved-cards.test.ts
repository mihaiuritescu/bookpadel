import type { Match } from '@bookpadel/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bookings, clubs, payments, refunds, users } from '../src/db/schema.ts';
import { at, createClub } from './club-helpers.ts';
import { startFakeStripe } from './fake-stripe.ts';
import { createTestApp, type TestApp } from './helpers.ts';

// 240 lei for the court: 60 lei when booking, 180 lei from the saved card at the deadline.
const PRICE = 24_000;
const REST = 18_000;
const MINUTE_MS = 60_000;

let t: TestApp;
let stripe: Awaited<ReturnType<typeof startFakeStripe>>;
beforeAll(async () => {
  stripe = await startFakeStripe();
  t = await createTestApp({ STRIPE_SECRET_KEY: 'sk_test_fake', STRIPE_API_URL: stripe.url });
});
afterAll(async () => {
  await t.close();
  stripe.close();
});
beforeEach(async () => {
  await t.app.background.idle();
  stripe.reset();
  // What an earlier test left unfinished must not take part in the next one.
  await t.db.update(bookings).set({ paymentState: 'settled' }).where(eq(bookings.paymentState, 'open'));
  await t.db.update(payments).set({ status: 'expired' }).where(eq(payments.status, 'pending'));
});

const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE_MS);
const ahead = (minutes: number) => ago(-minutes);
const idle = () => t.app.background.idle();
async function tick() {
  await t.app.payments.tick();
  await idle();
}

/** A split booking with the organiser's part paid. `beforePaying` changes it while the page is open. */
async function splitBooking(beforePaying?: (id: string) => Promise<unknown>) {
  const club = await createClub(t, {}, true);
  const player = await t.register({ firstName: 'Zoe', lastName: 'Card' });
  const admin = await t.register({ firstName: 'Zoe', lastName: 'Admin' });
  await t.db.update(users).set({ role: 'admin' }).where(eq(users.email, admin.email));
  const created = await player.send('POST', '/api/bookings', at(club.courtId, 18, { payment: 'split' }));
  const id: string = created.json().booking.id;
  await beforePaying?.(id);
  expect(stripe.payPage(created.json().checkoutUrl)).toBe(true);
  await player.send('POST', `/api/bookings/${id}/refresh-payment`);
  await idle();

  const autos = () => t.db.select().from(payments).where(and(eq(payments.bookingId, id), eq(payments.kind, 'auto')));
  return {
    club,
    player,
    id,
    autos,
    charge: async () => (await autos())[0]!,
    view: async (): Promise<Match> => (await player.send('GET', `/api/bookings/${id}`)).json().booking,
    async refresh() {
      await player.send('POST', `/api/bookings/${id}/refresh-payment`);
      await idle();
    },
    pay: () => player.send('POST', `/api/bookings/${id}/pay`, { what: 'rest' }),
    async cancelByClub() {
      expect((await club.send('POST', `/api/club/calendar/${id}/cancel`, { reason: null })).statusCode).toBe(204);
      await idle();
    },
    async due() {
      await t.db.update(bookings).set({ paymentDueAt: ago(1), freeCancelUntil: ago(1) }).where(eq(bookings.id, id));
      await tick();
    },
    /** As if the pause before the next attempt were over. */
    async next(times = 1) {
      for (let i = 0; i < times; i++) {
        await t.db.update(payments).set({ nextAttemptAt: ago(1) }).where(and(eq(payments.bookingId, id), eq(payments.kind, 'auto')));
        await tick();
      }
    },
    age: (minutes: number) =>
      t.db.update(payments).set({ createdAt: ago(minutes) }).where(and(eq(payments.bookingId, id), eq(payments.kind, 'auto'))),
    /** What Stripe really took for this booking, checkout and saved card. */
    async taken() {
      const mine = new Set((await t.db.select().from(payments).where(eq(payments.bookingId, id))).map((row) => row.id));
      return stripe.intents
        .filter((intent) => intent.status === 'succeeded' && mine.has(intent.metadata.paymentId!))
        .reduce((total, intent) => total + intent.amount, 0);
    },
    async returned() {
      const mine = (await t.db.select().from(payments).where(eq(payments.bookingId, id))).map((row) => row.id);
      const rows = await t.db.select().from(refunds).where(inArray(refunds.paymentId, mine));
      return rows.reduce((total, row) => total + row.amount, 0);
    },
    mailsTo: (who: 'player' | 'admin', subject: string) =>
      t.mails.filter((mail) => mail.to === (who === 'player' ? player.email : admin.email) && mail.subject.includes(subject)),
  };
}
const ASKED_TO_PAY = 'Mai ai de plătit';
const CHARGED = 'Am luat';
const STUCK = 'Nu putem lua';
const UNKNOWN = 'Nu știm dacă';

describe('a saved card that is charged', () => {
  it('takes the rest once', async () => {
    const b = await splitBooking();
    await b.due();
    await tick();
    expect(await b.taken()).toBe(PRICE);
    expect((await b.view()).payment).toMatchObject({ state: 'settled', outstanding: 0 });
    expect(b.mailsTo('player', CHARGED)).toHaveLength(1);
  });

  it('asks the organiser when it is refused', async () => {
    const b = await splitBooking();
    stripe.behaviour.charge = 'declined';
    await b.due();
    expect(await b.charge()).toMatchObject({ status: 'failed' });
    expect((await b.view()).payment).toMatchObject({ state: 'overdue', rest: REST });
  });

  it('is asked once when several things look at it at the same moment', async () => {
    const b = await splitBooking();
    stripe.behaviour.charge = 'down';
    await b.due();
    stripe.reset();
    let release!: () => void;
    stripe.behaviour.gate = new Promise<void>((resolve) => (release = resolve));
    await t.db.update(payments).set({ nextAttemptAt: ago(1), createdAt: ago(40) }).where(eq(payments.id, (await b.charge()).id));
    // Like two servers checking together.
    const internals = t.app.payments as unknown as { collect(id: string): Promise<void>; checkById(id: string): Promise<void> };
    const work = Promise.all([internals.collect(b.id), internals.checkById((await b.charge()).id)]);
    await new Promise((resolve) => setTimeout(resolve, 300));
    release();
    await work;
    await idle();
    expect(stripe.charges).toHaveLength(1);
    expect(await b.taken()).toBe(PRICE);
  });
});

describe('a charge whose answer was lost', () => {
  it('is found when the attempts run out, and nobody is asked again', async () => {
    const b = await splitBooking();
    stripe.behaviour.charge = 'lost';
    await b.due();
    await b.next(12);
    expect(await b.charge()).toMatchObject({ status: 'paid' });
    expect((await b.view()).payment).toMatchObject({ state: 'settled', outstanding: 0 });
    expect(b.mailsTo('player', ASKED_TO_PAY)).toHaveLength(0);
    expect(b.mailsTo('player', CHARGED)).toHaveLength(1);
    expect(await b.taken()).toBe(PRICE);
  });

  it('is found after 23 hours, without sending it again', async () => {
    const b = await splitBooking();
    stripe.behaviour.charge = 'lost';
    await b.due();
    await b.age(24 * 60);
    // Stripe has forgotten the key by now, so sending would take the money again.
    stripe.keys.clear();
    await b.next();
    expect(stripe.charges).toHaveLength(1);
    expect(await b.charge()).toMatchObject({ status: 'paid' });
    expect(b.mailsTo('player', ASKED_TO_PAY)).toHaveLength(0);
  });

  it('is found behind more than a page of the customer’s other payments', async () => {
    const b = await splitBooking();
    stripe.behaviour.charge = 'lost';
    await b.due();
    const { account, customer } = stripe.intents[0]!;
    for (let i = 0; i < 130; i++) {
      stripe.addIntent({ status: 'succeeded', amount: 500, account, customer, payment_method: 'pm_other', metadata: {} });
    }
    await b.age(24 * 60);
    stripe.intents.forEach((intent) => (intent.created -= intent.metadata.paymentId ? 24 * 3600 : 0));
    await b.next();
    expect(await b.charge()).toMatchObject({ status: 'paid' });
    expect(stripe.reads).toHaveLength(2);
  });

  it('is not looked for right after sending, when it can still be on its way', async () => {
    const b = await splitBooking();
    stripe.behaviour.charge = 'down';
    await b.due();
    await b.next(9);
    expect(await b.charge()).toMatchObject({ status: 'pending', attempts: 10 });
    expect((await b.charge()).nextAttemptAt!.getTime()).toBeGreaterThan(ahead(2).getTime());
    expect(stripe.reads).toHaveLength(0);
    await tick();
    expect(stripe.reads).toHaveLength(0);
  });

  it('leaves the organiser to pay only when Stripe has none', async () => {
    const b = await splitBooking();
    stripe.behaviour.charge = 'down';
    await b.due();
    await b.next(10);
    expect(stripe.reads).toHaveLength(1);
    expect(stripe.charges).toHaveLength(10);
    expect(await b.charge()).toMatchObject({ status: 'failed' });
    expect(b.mailsTo('player', ASKED_TO_PAY)).toHaveLength(1);
    expect(b.mailsTo('admin', STUCK)).toHaveLength(1);
  });

  it('is never replaced by a second charge when the organiser reloads', async () => {
    const b = await splitBooking();
    stripe.behaviour.charge = 'lost';
    await b.due();
    await b.age(30);
    stripe.behaviour.charge = 'ok';
    await b.refresh();
    await tick();
    expect(await b.autos()).toHaveLength(1);
    expect(await b.taken()).toBe(PRICE);
  });
});

describe('when Stripe cannot say whether it took the money', () => {
  it.each(['the attempts run out', '23 hours pass'])('waits and tells the admins once when %s', async (what) => {
    const b = await splitBooking();
    stripe.behaviour.charge = 'lost';
    await b.due();
    stripe.behaviour.lookupDown = true;
    if (what === '23 hours pass') await b.age(24 * 60);
    await b.next(16);
    expect(await b.charge()).toMatchObject({ status: 'pending' });
    expect((await b.view()).payment.state).toBe('open');
    expect(b.mailsTo('player', ASKED_TO_PAY)).toHaveLength(0);
    expect((await b.pay()).json().error.code).toBe('charge_in_progress');
    const told = b.mailsTo('admin', UNKNOWN);
    expect(told).toHaveLength(1);
    // It keeps asking, about once an hour.
    const { nextAttemptAt } = await b.charge();
    expect(nextAttemptAt!.getTime()).toBeLessThanOrEqual(ahead(61).getTime());
    expect(nextAttemptAt!.getTime()).toBeGreaterThan(ahead(50).getTime());

    stripe.behaviour.lookupDown = false;
    await b.next();
    expect(await b.charge()).toMatchObject({ status: 'paid' });
    expect(await b.taken()).toBe(PRICE);
  });
});

describe('a charge that is still processing', () => {
  it('is not a refusal, and is recorded when it succeeds', async () => {
    const b = await splitBooking();
    stripe.behaviour.charge = 'processing';
    await b.due();
    expect(await b.charge()).toMatchObject({ status: 'pending', intentId: expect.any(String) });
    await b.next(14);
    await b.age(30 * 60);
    await b.next(2);
    expect(await b.charge()).toMatchObject({ status: 'pending' });
    expect(stripe.charges).toHaveLength(1);
    expect(b.mailsTo('player', ASKED_TO_PAY)).toHaveLength(0);
    expect(b.mailsTo('admin', UNKNOWN)).toHaveLength(1);
    expect((await b.pay()).statusCode).toBe(409);

    stripe.intents[0]!.status = 'succeeded';
    await b.next();
    expect(await b.charge()).toMatchObject({ status: 'paid' });
    expect(await b.taken()).toBe(PRICE);
  });

  it.each(['requires_payment_method', 'canceled'])('asks the organiser when it ends as %s', async (status) => {
    const b = await splitBooking();
    stripe.behaviour.charge = 'processing';
    await b.due();
    stripe.intents[0]!.status = status;
    await b.next();
    expect(await b.charge()).toMatchObject({ status: 'failed' });
    expect((await b.view()).payment.state).toBe('overdue');
  });
});

describe('a booking that no longer owes', () => {
  it('is not charged again after the club cancelled', async () => {
    const b = await splitBooking();
    stripe.behaviour.charge = 'down';
    await b.due();
    await b.cancelByClub();
    stripe.behaviour.charge = 'ok';
    await b.age(40);
    await b.next();
    expect(stripe.charges).toHaveLength(1);
    expect(await b.charge()).toMatchObject({ status: 'expired' });
    expect(await b.taken()).toBe(6_000);
  });

  it('gets back what was taken, without being told that it was charged', async () => {
    const b = await splitBooking();
    stripe.behaviour.charge = 'lost';
    await b.due();
    await b.cancelByClub();
    await b.age(40);
    await b.next();
    expect(stripe.charges).toHaveLength(1);
    expect(await b.charge()).toMatchObject({ status: 'paid' });
    expect(await b.returned()).toBe(PRICE);
    expect(b.mailsTo('player', CHARGED)).toHaveLength(0);
  });

  it('does not wait hours for that', async () => {
    const b = await splitBooking();
    stripe.behaviour.charge = 'down';
    await b.due();
    await t.db.update(payments).set({ nextAttemptAt: ahead(500) }).where(eq(payments.id, (await b.charge()).id));
    await b.cancelByClub();
    expect((await b.charge()).nextAttemptAt!.getTime()).toBeLessThan(ahead(5).getTime());
    await b.next();
    expect(await b.charge()).toMatchObject({ status: 'expired' });
  });

  it('does not wait hours either when it was cancelled during the request', async () => {
    const b = await splitBooking();
    stripe.behaviour.charge = 'down';
    await b.due();
    await b.next(7);
    stripe.behaviour.charge = 'lost';
    let release!: () => void;
    stripe.behaviour.gate = new Promise<void>((resolve) => (release = resolve));
    const sending = b.next();
    while (stripe.charges.length < 9) await new Promise((resolve) => setTimeout(resolve, 20));
    // Not waiting for the background: the charge is part of it.
    await b.club.send('POST', `/api/club/calendar/${b.id}/cancel`, { reason: null });
    release();
    await sending;
    await idle();
    expect((await b.charge()).nextAttemptAt!.getTime()).toBeLessThan(ahead(5).getTime());
  });

  it('still owes after cancelling late', async () => {
    const b = await splitBooking();
    await t.db.update(bookings).set({ freeCancelUntil: ago(1) }).where(eq(bookings.id, b.id));
    stripe.behaviour.charge = 'down';
    await b.player.send('POST', `/api/bookings/${b.id}/cancel`);
    await idle();
    stripe.behaviour.charge = 'ok';
    await b.next();
    expect(await b.charge()).toMatchObject({ status: 'paid' });
    expect(await b.returned()).toBe(0);
  });
});

describe('a repeated request', () => {
  it('stays the same when the club changes its name', async () => {
    const b = await splitBooking();
    stripe.behaviour.charge = 'processing';
    await b.due();
    // As if the answer had been lost before its id was saved.
    await t.db.update(payments).set({ intentId: null, status: 'pending' }).where(eq(payments.id, (await b.charge()).id));
    await t.db.update(bookings).set({ paymentState: 'open' }).where(eq(bookings.id, b.id));
    await t.db.update(clubs).set({ name: sql`concat(${clubs.name}, ' Nou')` }).where(eq(clubs.id, b.club.clubId));
    await b.next();
    expect(stripe.charges).toHaveLength(2);
    expect(stripe.charges[1]).toEqual(stripe.charges[0]);
  });

  it('that Stripe refuses as different is looked up, never sent under another key', async () => {
    const b = await splitBooking();
    stripe.behaviour.charge = 'lost';
    await b.due();
    for (const [key, known] of stripe.keys) stripe.keys.set(key, { ...known, body: 'something else' });
    await b.next();
    expect(await b.charge()).toMatchObject({ status: 'pending' });
    await b.next();
    expect(new Set(stripe.charges.map((charge) => charge.key)).size).toBe(1);
    expect(stripe.charges).toHaveLength(2);
    expect(await b.charge()).toMatchObject({ status: 'paid' });
    expect(await b.taken()).toBe(PRICE);
  });
});

describe('around the charge', () => {
  it('is not due at once when the first payment came after the deadline', async () => {
    let startsAt!: Date;
    const b = await splitBooking(async (id) => {
      startsAt = (await t.db.select().from(bookings).where(eq(bookings.id, id)))[0]!.startsAt;
      await t.db.update(bookings).set({ paymentDueAt: ago(7), freeCancelUntil: ago(7) }).where(eq(bookings.id, id));
    });
    await tick();
    expect(stripe.charges).toHaveLength(0);
    expect((await b.view()).payment.dueAt).toBe(startsAt.toISOString());
  });

  it('does not charge next to a page that opened a moment before', async () => {
    const b = await splitBooking();
    const internals = t.app.payments as unknown as { closeAll(id: string): Promise<void> };
    const closeAll = internals.closeAll.bind(t.app.payments);
    let url = '';
    vi.spyOn(internals, 'closeAll').mockImplementationOnce(async (id) => {
      await closeAll(id);
      url = (await b.pay()).json().url;
      stripe.payPage(url);
    });
    await b.due();
    await b.next();
    vi.restoreAllMocks();
    expect(stripe.charges).toHaveLength(0);
    expect(await b.taken()).toBe(PRICE);
    expect((await b.view()).payment).toMatchObject({ state: 'settled', outstanding: 0 });
  });

  it('keeps a deadline that is still ahead', async () => {
    const deadline = new Date(Math.ceil(ahead(90).getTime() / 1000) * 1000);
    const b = await splitBooking((id) =>
      t.db.update(bookings).set({ paymentDueAt: deadline, freeCancelUntil: deadline }).where(eq(bookings.id, id)),
    );
    expect((await b.view()).payment.dueAt).toBe(deadline.toISOString());
  });

  it('does not open a second page for what turns out to be paid', async () => {
    const b = await splitBooking();
    expect(stripe.payPage((await b.pay()).json().url)).toBe(true);
    await t.db.update(payments).set({ createdAt: ago(27) }).where(and(eq(payments.bookingId, b.id), eq(payments.kind, 'rest')));
    const again = await b.pay();
    await idle();
    expect(again.json().error?.code).toBe('nothing_due');
    expect((await t.db.select().from(payments).where(eq(payments.bookingId, b.id))).filter((row) => row.status === 'pending')).toEqual([]);
    expect(await b.taken()).toBe(PRICE);
  });
});
