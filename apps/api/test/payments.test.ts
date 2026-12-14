import type { Match, SimulatedCard } from '@bookpadel/shared';
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bookings, bookingSlots, payments, refunds, users } from '../src/db/schema.ts';
import { SimulatedProvider } from '../src/modules/payments/simulated.ts';
import { at, createClub } from './club-helpers.ts';
import { createTestApp, type TestApp } from './helpers.ts';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

type Club = Awaited<ReturnType<typeof createClub>>;
type Player = Awaited<ReturnType<typeof newPlayer>>;
async function newPlayer(firstName: string) {
  const player = await t.register({ firstName, lastName: 'Test' });
  return { ...player, id: (await player.user()).id as string };
}
const onlineClub = () => createClub(t, {}, true);
const code = (response: { json(): { error: { code: string } } }) => response.json().error.code;
const idle = () => t.app.background.idle();
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
const ahead = (minutes: number) => ago(-minutes);

/** 240 lei at 18:00, so 60 lei each. */
const start = (player: Player, club: Club, payment: string, overrides = {}) =>
  player.send('POST', '/api/bookings', at(club.courtId, 18, { payment, ...overrides }));
const sessionOf = (url: string) => url.split('/').at(-1)!;
const swipe = (player: Player, url: string, card: SimulatedCard = 'works') =>
  player.send('POST', `/api/simulated-payments/${sessionOf(url)}`, { card });

async function view(player: Player, id: string): Promise<Match> {
  return (await player.send('GET', `/api/bookings/${id}`)).json().booking;
}
async function comeBack(player: Player, id: string): Promise<Match> {
  const response = await player.send('POST', `/api/bookings/${id}/refresh-payment`);
  await idle();
  return response.json().booking;
}
async function book(player: Player, club: Club, payment: string, card: SimulatedCard = 'works', overrides = {}) {
  const { booking, checkoutUrl } = (await start(player, club, payment, overrides)).json();
  await swipe(player, checkoutUrl, card);
  return comeBack(player, booking.id);
}
async function join(organiser: Player, id: string, ...players: Player[]) {
  await organiser.send('POST', `/api/matches/${id}/invites`, { userIds: players.map((player) => player.id) });
  for (const player of players) await player.send('POST', `/api/matches/${id}/respond`, { accept: true });
}
const pay = (player: Player, id: string, what = 'share') => player.send('POST', `/api/bookings/${id}/pay`, { what });
async function payNow(player: Player, id: string, what = 'share') {
  await swipe(player, (await pay(player, id, what)).json().url);
  return comeBack(player, id);
}
const setDue = (id: string, when: Date) =>
  t.db.update(bookings).set({ paymentDueAt: when, freeCancelUntil: when }).where(eq(bookings.id, id));
async function tick() {
  await t.app.payments.tick();
  await idle();
}
/** As if the pause before the next attempt were over. */
async function retryNow(id: string) {
  await t.db.update(payments).set({ nextAttemptAt: ago(1) }).where(and(eq(payments.bookingId, id), eq(payments.kind, 'auto')));
  await tick();
}
/** Every bani that moved, for a booking. */
async function money(id: string) {
  const paid = await t.db.select().from(payments).where(eq(payments.bookingId, id));
  const back = await t.db.select({ refund: refunds }).from(refunds).innerJoin(payments, eq(payments.id, refunds.paymentId)).where(eq(payments.bookingId, id));
  const total = (rows: { amount: number }[]) => rows.reduce((sum, row) => sum + row.amount, 0);
  return {
    kept: total(paid.filter((row) => row.status === 'paid')) - total(back.map((row) => row.refund)),
    refunds: back.map((row) => [row.refund.amount, row.refund.status]),
    kinds: paid.map((row) => `${row.kind}:${row.status}`),
  };
}
const notes = async (player: Player) =>
  (await player.send('GET', '/api/inbox/notifications')).json().notifications.map((n: { type: string; amount?: number }) => [n.type, n.amount]);
const lastMail = (player: Player) => t.mails.findLast((mail) => mail.to === player.email);

describe('clubs', () => {
  it('connect once, and always keep one way to be paid', async () => {
    const club = await createClub(t);
    const read = async () => (await club.send('GET', '/api/club/payments')).json();
    expect(await read()).toMatchObject({ provider: 'simulated', isConnected: false, canCharge: false, payAtClub: true });
    expect(code(await club.send('PUT', '/api/club/payments', { payAtClub: false }))).toBe('payment_unavailable');
    expect((await club.send('POST', '/api/club/payments/connect')).json().url).toContain('/club/payments');
    expect((await club.send('POST', '/api/club/payments/refresh')).json()).toMatchObject({ canCharge: true });
    expect((await club.send('PUT', '/api/club/payments', { payAtClub: false })).json().payAtClub).toBe(false);
    const player = await newPlayer('Ana');
    expect((await player.send('GET', `/api/clubs/${club.clubId}`)).json().club.accepts).toEqual({ online: true, atClub: false });
    expect(code(await start(player, club, 'club'))).toBe('payment_unavailable');
    expect((await player.send('GET', '/api/club/payments')).statusCode).toBe(403);
  });

  it('without online payment only take money at the club', async () => {
    const club = await createClub(t);
    const player = await newPlayer('Ana');
    for (const payment of ['full', 'split']) expect(code(await start(player, club, payment))).toBe('payment_unavailable');
    const { booking, checkoutUrl } = (await start(player, club, 'club')).json();
    expect(checkoutUrl).toBeNull();
    expect(booking).toMatchObject({ status: 'confirmed', payment: { mode: 'club', state: null, outstanding: 0, myShare: 0 } });
  });
});

describe('paying for a booking', () => {
  it('keeps the court, and books it only when the payment arrived', async () => {
    const club = await onlineClub();
    const [ana, vlad] = [await newPlayer('Ana'), await newPlayer('Vlad')];
    const { booking, checkoutUrl } = (await start(ana, club, 'full')).json();
    expect(booking).toMatchObject({ status: 'pending', conversationId: null });
    expect(code(await start(vlad, club, 'full'))).toBe('slot_taken');
    await idle();
    expect(lastMail(ana)?.subject).not.toMatch(/^Rezervare confirmată/);
    expect((await ana.send('GET', '/api/bookings')).json().bookings).toEqual([]);
    expect((await club.send('GET', `/api/club/calendar?date=${booking.date}`)).json().entries).toMatchObject([{ status: 'pending' }]);
    // Coming back without having paid changes nothing, whatever the address says.
    expect((await comeBack(ana, booking.id)).status).toBe('pending');
    expect((await ana.send('POST', `/api/bookings/${booking.id}/checkout`)).json().url).toBe(checkoutUrl);

    expect((await swipe(vlad, checkoutUrl, 'refused')).statusCode).toBe(409);
    expect((await swipe(ana, checkoutUrl)).statusCode).toBe(204);
    expect(await comeBack(ana, booking.id)).toMatchObject({
      status: 'confirmed', holdUntil: null, payment: { mode: 'full', state: 'settled', paid: 24_000, outstanding: 0 },
    });
    expect((await view(ana, booking.id)).conversationId).toEqual(expect.any(String));
    expect(lastMail(ana)?.text).toContain('Plată: Plătit online');
    expect(lastMail(club as never)?.subject).toMatch(/^Rezervare nouă/);
    expect((await swipe(ana, checkoutUrl)).statusCode).toBe(409);
  });

  it('gives the court back after ten minutes, or when the player gives up', async () => {
    const club = await onlineClub();
    const [ana, vlad] = [await newPlayer('Ana'), await newPlayer('Vlad')];
    const { booking, checkoutUrl } = (await start(ana, club, 'full')).json();
    await tick();
    expect((await view(ana, booking.id)).status).toBe('pending');
    await t.db.update(bookings).set({ holdUntil: ago(1) }).where(eq(bookings.id, booking.id));
    await tick();
    expect((await view(ana, booking.id)).status).toBe('expired');
    expect((await swipe(ana, checkoutUrl)).statusCode).toBe(409);
    expect((await ana.send('GET', '/api/bookings?scope=past')).json().bookings).toEqual([]);

    const second = (await start(vlad, club, 'full')).json().booking;
    await vlad.send('POST', `/api/bookings/${second.id}/abandon`);
    expect((await view(vlad, second.id)).status).toBe('expired');
    // Starting again gives up the court from before.
    const third = (await start(ana, club, 'full')).json().booking;
    expect((await start(ana, club, 'split', { start: 20 * 60 })).statusCode).toBe(201);
    expect((await view(ana, third.id)).status).toBe('expired');
    expect((await start(vlad, club, 'full')).statusCode).toBe(201);
  });

  it('does not blame the card when the payment page cannot be opened', async () => {
    const club = await onlineClub();
    const [ana, vlad] = [await newPlayer('Ana'), await newPlayer('Vlad')];
    const broken = vi.spyOn(SimulatedProvider.prototype, 'createCheckout').mockRejectedValueOnce(new Error('No permission'));
    try {
      const response = await start(ana, club, 'full');
      expect(response.statusCode).toBe(502);
      expect(code(response)).toBe('payment_provider_failed');
    } finally {
      broken.mockRestore();
    }
    // The court is free again at once.
    expect((await start(vlad, club, 'full')).statusCode).toBe(201);
  });

  it('books the court when the money came in the last second, even if nobody came back', async () => {
    const club = await onlineClub();
    const ana = await newPlayer('Ana');
    const { booking, checkoutUrl } = (await start(ana, club, 'full')).json();
    await swipe(ana, checkoutUrl);
    await t.db.update(bookings).set({ holdUntil: ago(1) }).where(eq(bookings.id, booking.id));
    await tick();
    expect((await view(ana, booking.id)).status).toBe('confirmed');
  });

  it('counts once, however many times it is reported', async () => {
    const club = await onlineClub();
    const ana = await newPlayer('Ana');
    const { booking, checkoutUrl } = (await start(ana, club, 'split')).json();
    await swipe(ana, checkoutUrl);
    await Promise.all([1, 2, 3, 4].map(() => ana.send('POST', `/api/bookings/${booking.id}/refresh-payment`)));
    await t.app.payments.checkSession(sessionOf(checkoutUrl));
    await tick();
    expect(await money(booking.id)).toEqual({ kept: 6_000, refunds: [], kinds: ['share:paid'] });
    expect(t.mails.filter((mail) => mail.to === ana.email && /^Rezervare confirmată/.test(mail.subject))).toHaveLength(1);
  });

  it('invites the earlier group only once it is paid', async () => {
    const club = await onlineClub();
    const [ana, vlad] = [await newPlayer('Ana'), await newPlayer('Vlad')];
    const first = await book(ana, club, 'full');
    await join(ana, first.id, vlad);
    const { booking, checkoutUrl } = (await start(ana, club, 'full', { start: 20 * 60, inviteFrom: first.id })).json();
    await idle();
    expect((await vlad.send('GET', '/api/bookings?scope=pending')).json().bookings).toEqual([]);
    await swipe(ana, checkoutUrl);
    await comeBack(ana, booking.id);
    expect((await vlad.send('GET', '/api/bookings?scope=pending')).json().bookings).toHaveLength(1);
  });
});

describe('splitting', () => {
  it('lets each player pay their part once', async () => {
    const club = await onlineClub();
    const [ana, vlad, ioana] = [await newPlayer('Ana'), await newPlayer('Vlad'), await newPlayer('Ioana')];
    const booking = await book(ana, club, 'split');
    expect(booking).toMatchObject({ status: 'confirmed', payment: { state: 'open', paid: 6_000, outstanding: 18_000, myShare: 0, rest: 18_000 } });
    await join(ana, booking.id, vlad);
    expect((await view(vlad, booking.id)).payment).toMatchObject({ myShare: 6_000, rest: 0 });
    expect(code(await pay(vlad, booking.id, 'rest'))).toBe('nothing_due');
    expect((await pay(ioana, booking.id)).statusCode).toBe(409);
    // The same page when asking twice, so a second tab cannot pay again.
    const [one, two] = [(await pay(vlad, booking.id)).json().url, (await pay(vlad, booking.id)).json().url];
    expect(one).toBe(two);
    await swipe(vlad, one);
    expect(await comeBack(vlad, booking.id)).toMatchObject({ payment: { paid: 12_000, outstanding: 12_000, myShare: 0 } });
    expect(code(await pay(vlad, booking.id))).toBe('nothing_due');
    expect((await view(ana, booking.id)).players.map((entry) => entry.hasPaid)).toEqual([true, true]);
    // Outsiders see how it is paid, not who paid.
    await ana.send('PUT', `/api/matches/${booking.id}/settings`, { visibility: 'open', joinMode: 'instant', levelMin: null, levelMax: null });
    const outside = await view(ioana, booking.id);
    expect(outside.payment).toMatchObject({ mode: 'split', paid: 0, outstanding: 0 });
    expect(outside.players.some((entry) => entry.hasPaid)).toBe(false);
  });

  it('charges the organiser for whoever did not pay by the deadline', async () => {
    const club = await onlineClub();
    const [ana, vlad, ioana] = [await newPlayer('Ana'), await newPlayer('Vlad'), await newPlayer('Ioana')];
    const booking = await book(ana, club, 'split');
    await join(ana, booking.id, vlad, ioana);
    await payNow(vlad, booking.id);
    const late = (await pay(ioana, booking.id)).json().url;
    await tick();
    expect((await money(booking.id)).kept).toBe(12_000);
    await setDue(booking.id, ago(1));
    await tick();
    await tick();
    expect(await money(booking.id)).toEqual({ kept: 24_000, refunds: [], kinds: ['share:paid', 'share:paid', 'share:expired', 'auto:paid'] });
    expect((await view(ana, booking.id)).payment).toMatchObject({ state: 'settled', outstanding: 0, rest: 0 });
    expect((await notes(ana))[0]).toEqual(['payment_charged', 12_000]);
    expect(lastMail(ana)?.subject).toContain('120 lei');
    // Too late for her page and for a new one.
    expect((await swipe(ioana, late)).statusCode).toBe(409);
    expect(code(await pay(ioana, booking.id))).toBe('nothing_due');
  });

  it('is settled without a charge when everyone paid', async () => {
    const club = await onlineClub();
    const [ana, vlad] = [await newPlayer('Ana'), await newPlayer('Vlad')];
    const booking = await book(ana, club, 'split', 'fails_later', { courtId: club.smallCourtId });
    await join(ana, booking.id, vlad);
    expect((await view(vlad, booking.id)).payment.myShare).toBe(12_000);
    await payNow(vlad, booking.id);
    await setDue(booking.id, ago(1));
    await tick();
    expect((await money(booking.id)).kinds).toEqual(['share:paid', 'share:paid']);
    expect((await view(ana, booking.id)).payment.state).toBe('settled');
  });

  it('lets the organiser pay the rest early, also for guests', async () => {
    const club = await onlineClub();
    const [ana, vlad] = [await newPlayer('Ana'), await newPlayer('Vlad')];
    const booking = await book(ana, club, 'split');
    await ana.send('POST', `/api/matches/${booking.id}/guests`, { name: 'Gigi' });
    await join(ana, booking.id, vlad);
    expect((await payNow(ana, booking.id, 'rest')).payment).toMatchObject({ outstanding: 0, rest: 0, state: 'open' });
    expect((await view(vlad, booking.id)).payment.myShare).toBe(0);
    await setDue(booking.id, ago(1));
    await tick();
    expect(await money(booking.id)).toMatchObject({ kept: 24_000, refunds: [] });
  });

  it('gives back what was paid twice when two people are faster than each other', async () => {
    const club = await onlineClub();
    const [ana, vlad] = [await newPlayer('Ana'), await newPlayer('Vlad')];
    const booking = await book(ana, club, 'split');
    await join(ana, booking.id, vlad);
    const rest = (await pay(ana, booking.id, 'rest')).json().url;
    await payNow(vlad, booking.id);
    await swipe(ana, rest);
    await comeBack(ana, booking.id);
    expect(await money(booking.id)).toMatchObject({ kept: 24_000, refunds: [[6_000, 'done']] });
    expect((await notes(ana))[0]).toEqual(['payment_refunded', 6_000]);
  });

  it('reminds whoever has not paid, once, a day before', async () => {
    const club = await onlineClub();
    const [ana, vlad, ioana] = [await newPlayer('Ana'), await newPlayer('Vlad'), await newPlayer('Ioana')];
    const booking = await book(ana, club, 'split');
    await join(ana, booking.id, vlad, ioana);
    await payNow(vlad, booking.id);
    await t.db.update(bookings).set({ paymentDueAt: ahead(20 * 60), createdAt: ago(60 * 24) }).where(eq(bookings.id, booking.id));
    await tick();
    await tick();
    const reminders = async (player: Player) => (await notes(player)).filter(([type]: [string]) => type === 'payment_reminder');
    expect(await reminders(ioana)).toEqual([['payment_reminder', 6_000]]);
    expect(await reminders(ana)).toEqual([['payment_reminder', 12_000]]);
    expect(await reminders(vlad)).toEqual([]);
    expect(lastMail(ioana)?.subject).toBe('Plătește partea ta de teren: 60 lei');
  });
});

describe('when the organiser’s card is refused later', () => {
  it('waits for the money, blocks new bookings and can be paid by hand', async () => {
    const club = await onlineClub();
    const ana = await newPlayer('Ana');
    const booking = await book(ana, club, 'split', 'fails_later');
    await setDue(booking.id, ago(1));
    await tick();
    await tick();
    expect((await money(booking.id)).kinds).toEqual(['share:paid', 'auto:failed']);
    expect((await view(ana, booking.id)).payment).toMatchObject({ state: 'overdue', outstanding: 18_000, rest: 18_000, myShare: 0 });
    expect(lastMail(ana)?.subject).toBe('Mai ai de plătit 180 lei pentru teren');
    expect((await ana.send('GET', '/api/inbox')).json().overdueBookingId).toBe(booking.id);
    expect(code(await start(ana, club, 'full', { start: 21 * 60 }))).toBe('payment_overdue');
    expect((await club.send('GET', `/api/club/calendar?date=${booking.date}`)).json().entries[0].payment).toEqual({ mode: 'split', state: 'overdue', paid: 6_000, outstanding: 18_000 });
    expect((await club.send('GET', '/api/club/payments')).json().payments.map((p: { status: string }) => p.status)).toEqual(['failed', 'paid']);
    expect((await payNow(ana, booking.id, 'rest')).payment).toMatchObject({ state: 'settled', outstanding: 0 });
    expect((await ana.send('GET', '/api/inbox')).json().overdueBookingId).toBeNull();
    expect((await start(ana, club, 'full', { start: 21 * 60 })).statusCode).toBe(201);
  });

  it('finishes a charge that was interrupted, without charging twice', async () => {
    const club = await onlineClub();
    const ana = await newPlayer('Ana');
    const booking = await book(ana, club, 'split');
    await setDue(booking.id, ago(1));
    const { simulated } = t;
    const real = simulated.chargeSavedCard;
    const asked: string[] = [];
    // The money is taken, and then the connection breaks.
    simulated.chargeSavedCard = async (charge) => {
      asked.push(charge.paymentId);
      throw new Error('connection lost');
    };
    await tick();
    expect((await money(booking.id)).kinds).toEqual(['share:paid', 'auto:pending']);
    expect(code(await pay(ana, booking.id, 'rest'))).toBe('nothing_due');
    simulated.chargeSavedCard = async (charge) => {
      asked.push(charge.paymentId);
      return real.call(simulated, charge);
    };
    // Not at once, but after a pause.
    await tick();
    expect(asked).toHaveLength(1);
    await retryNow(booking.id);
    simulated.chargeSavedCard = real;
    expect(asked).toHaveLength(2);
    // The same id both times: that is what makes Stripe answer instead of charging again.
    expect(new Set(asked).size).toBe(1);
    expect(await money(booking.id)).toMatchObject({ kept: 24_000, kinds: ['share:paid', 'auto:paid'] });
  });
});

describe('when a saved card cannot be charged for another reason', () => {
  const broken = () => vi.spyOn(t.simulated, 'chargeSavedCard').mockRejectedValue(new Error('No permission'));
  afterEach(() => vi.restoreAllMocks());
  const alerts = (admin: Player, id: string) =>
    t.mails.filter((mail) => mail.to === admin.email && mail.subject.startsWith('Nu putem lua') && mail.text.includes(id));
  async function dueBooking() {
    const club = await onlineClub();
    const [ana, admin] = [await newPlayer('Ana'), await newPlayer('Admin')];
    await t.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.id));
    const booking = await book(ana, club, 'split');
    await setDue(booking.id, ago(1));
    const charge = async () => (await t.db.select().from(payments).where(eq(payments.bookingId, booking.id))).find((p) => p.kind === 'auto')!;
    return { club, ana, admin, booking, charge };
  }

  it('waits longer each time, tells the admins once and then asks the organiser', async () => {
    const { ana, admin, booking, charge } = await dueBooking();
    const asked = broken();
    await tick();
    const first = await charge();
    expect(first).toMatchObject({ status: 'pending', attempts: 1 });
    expect(first.nextAttemptAt!.getTime()).toBeGreaterThan(ahead(1).getTime());
    for (let i = 2; i <= 4; i++) await retryNow(booking.id);
    expect((await charge()).nextAttemptAt!.getTime()).toBeGreaterThan(ahead(15).getTime());
    expect(alerts(admin, first.id)).toHaveLength(0);
    await retryNow(booking.id);
    expect(alerts(admin, first.id)).toHaveLength(1);
    expect((await view(ana, booking.id)).payment.state).toBe('open');

    for (let i = 6; i <= 13; i++) await retryNow(booking.id);
    expect(asked).toHaveBeenCalledTimes(10);
    expect(alerts(admin, first.id)).toHaveLength(1);
    expect((await money(booking.id)).kinds).toEqual(['share:paid', 'auto:failed']);
    expect((await view(ana, booking.id)).payment).toMatchObject({ state: 'overdue', rest: 18_000 });
    expect(lastMail(ana)?.subject).toBe('Mai ai de plătit 180 lei pentru teren');
    expect((await payNow(ana, booking.id, 'rest')).payment).toMatchObject({ state: 'settled', outstanding: 0 });
  });

  it('never asks again after a day, when Stripe would take it for a new charge', async () => {
    const { ana, admin, booking, charge } = await dueBooking();
    const asked = broken();
    await tick();
    await t.db.update(payments).set({ createdAt: ago(24 * 60) }).where(eq(payments.id, (await charge()).id));
    await retryNow(booking.id);
    expect(asked).toHaveBeenCalledTimes(1);
    expect((await view(ana, booking.id)).payment.state).toBe('overdue');
    expect(alerts(admin, (await charge()).id)).toHaveLength(1);
  });

  it('asks nobody for money when the club cancelled in the meantime', async () => {
    const { club, ana, booking, charge } = await dueBooking();
    broken();
    await tick();
    expect((await club.send('POST', `/api/club/calendar/${booking.id}/cancel`, { reason: 'Ploaie' })).statusCode).toBeLessThan(300);
    await idle();
    await t.db.update(payments).set({ createdAt: ago(24 * 60) }).where(eq(payments.id, (await charge()).id));
    await retryNow(booking.id);
    expect((await charge()).status).toBe('failed');
    expect((await view(ana, booking.id)).payment).toMatchObject({ state: 'settled', outstanding: 0 });
    expect((await ana.send('GET', '/api/inbox')).json().overdueBookingId).toBeNull();
  });
});

describe('giving money back', () => {
  it('returns everything when cancelled in time, to whoever paid', async () => {
    const club = await onlineClub();
    const [ana, vlad, ioana] = [await newPlayer('Ana'), await newPlayer('Vlad'), await newPlayer('Ioana')];
    const booking = await book(ana, club, 'split');
    await join(ana, booking.id, vlad, ioana);
    await payNow(vlad, booking.id);
    const open = (await pay(ioana, booking.id)).json().url;
    await ana.send('POST', `/api/bookings/${booking.id}/cancel`);
    await idle();
    expect(await money(booking.id)).toMatchObject({ kept: 0, refunds: [[6_000, 'done'], [6_000, 'done']] });
    expect(await view(ana, booking.id)).toMatchObject({ status: 'cancelled', payment: { state: 'settled', paid: 0, refunded: 12_000, outstanding: 0 } });
    expect((await swipe(ioana, open)).statusCode).toBe(409);
    expect(t.mails.findLast((mail) => mail.to === vlad.email)?.text).toContain('se întoarce pe card');
    expect((await notes(vlad)).map(([type]: [string]) => type)).toContain('payment_refunded');
    await setDue(booking.id, ago(1));
    await tick();
    expect((await money(booking.id)).kept).toBe(0);
  });

  it('returns nothing after the deadline, and still collects the rest', async () => {
    const club = await onlineClub();
    const [ana, vlad, bogdan] = [await newPlayer('Ana'), await newPlayer('Vlad'), await newPlayer('Bogdan')];
    const full = await book(bogdan, club, 'full', 'works', { start: 21 * 60 });
    await setDue(full.id, ago(1));
    await bogdan.send('POST', `/api/bookings/${full.id}/cancel`);
    await idle();
    expect(await money(full.id)).toMatchObject({ kept: 24_000, refunds: [] });

    // Booked after the deadline: the rest would have been due at the start of the match.
    const booking = await book(ana, club, 'split');
    await join(ana, booking.id, vlad);
    await t.db.update(bookings).set({ freeCancelUntil: ago(60) }).where(eq(bookings.id, booking.id));
    await ana.send('POST', `/api/bookings/${booking.id}/cancel`);
    await idle();
    expect(await money(booking.id)).toMatchObject({ kept: 24_000, refunds: [], kinds: ['share:paid', 'auto:paid'] });
    expect(lastMail(vlad)?.text).toContain('plățile nu se returnează');
    expect(await t.db.select().from(bookingSlots).where(eq(bookingSlots.bookingId, booking.id))).toEqual([]);
  });

  it('returns everything when the club cancels, also after the deadline', async () => {
    const club = await onlineClub();
    const ana = await newPlayer('Ana');
    const booking = await book(ana, club, 'split');
    await setDue(booking.id, ago(1));
    await tick();
    expect((await money(booking.id)).kept).toBe(24_000);
    await club.send('POST', `/api/club/calendar/${booking.id}/cancel`, { reason: 'Inundație' });
    await idle();
    expect(await money(booking.id)).toMatchObject({ kept: 0, refunds: [[6_000, 'done'], [18_000, 'done']] });
    expect((await club.send('GET', '/api/club/payments')).json().payments).toMatchObject([
      { kind: 'auto', amount: 18_000, refunded: 18_000 },
      { kind: 'share', amount: 6_000, refunded: 6_000 },
    ]);
  });

  it('returns a player’s part when they leave in time; afterwards they cannot be sent away', async () => {
    const club = await onlineClub();
    const [ana, vlad, ioana] = [await newPlayer('Ana'), await newPlayer('Vlad'), await newPlayer('Ioana')];
    const booking = await book(ana, club, 'split');
    await join(ana, booking.id, vlad, ioana);
    await payNow(vlad, booking.id);
    await payNow(ioana, booking.id);
    await vlad.send('POST', `/api/matches/${booking.id}/leave`);
    await idle();
    expect(await money(booking.id)).toMatchObject({ kept: 12_000, refunds: [[6_000, 'done']] });
    // Back in, he has to pay again.
    await join(ana, booking.id, vlad);
    expect((await view(vlad, booking.id)).payment.myShare).toBe(6_000);

    await setDue(booking.id, ago(1));
    await tick();
    const entry = (await view(ana, booking.id)).players.find((item) => item.player?.id === ioana.id)!;
    expect(code(await ana.send('DELETE', `/api/matches/${booking.id}/players/${entry.id}`))).toBe('player_paid');
    expect((await ioana.send('POST', `/api/matches/${booking.id}/leave`)).statusCode).toBe(204);
    await idle();
    expect(await money(booking.id)).toMatchObject({ kept: 24_000, refunds: [[6_000, 'done']] });
  });

  it('returns a payment that arrives after its payer left or the match was cancelled', async () => {
    const club = await onlineClub();
    const [ana, vlad, ioana] = [await newPlayer('Ana'), await newPlayer('Vlad'), await newPlayer('Ioana')];
    const booking = await book(ana, club, 'split');
    await join(ana, booking.id, vlad, ioana);
    const [vladPays, ioanaPays] = [(await pay(vlad, booking.id)).json().url, (await pay(ioana, booking.id)).json().url];
    await vlad.send('POST', `/api/matches/${booking.id}/leave`);
    await swipe(vlad, vladPays);
    await t.app.payments.checkSession(sessionOf(vladPays));
    await idle();
    expect(await money(booking.id)).toMatchObject({ kept: 6_000, refunds: [[6_000, 'done']] });
    await swipe(ioana, ioanaPays);
    await ana.send('POST', `/api/bookings/${booking.id}/cancel`);
    await idle();
    expect((await money(booking.id)).kept).toBe(0);
  });

  it('keeps trying when the refund does not go through, and tells the club in the end', async () => {
    const club = await onlineClub();
    const ana = await newPlayer('Ana');
    const booking = await book(ana, club, 'full');
    const real = t.simulated.refund;
    let attempts = 0;
    t.simulated.refund = async () => {
      attempts++;
      throw new Error('insufficient funds');
    };
    await ana.send('POST', `/api/bookings/${booking.id}/cancel`);
    await idle();
    await tick();
    expect(attempts).toBe(1);
    for (let i = 0; i < 15; i++) {
      await t.db.update(refunds).set({ nextAttemptAt: ago(1) });
      await tick();
    }
    expect(attempts).toBe(12);
    expect((await notes(ana))[0]).toEqual(['payment_refund_failed', 24_000]);
    expect(lastMail(ana)?.subject).toBe('240 lei nu au ajuns înapoi pe cardul tău');
    expect((await money(booking.id)).refunds).toEqual([[24_000, 'failed']]);
    expect((await club.send('GET', '/api/club/payments')).json().payments[0].refundFailed).toBe(true);
    t.simulated.refund = real;
  });

  it('tells the player, the club and the admins once when the bank sends the money back later', async () => {
    const club = await onlineClub();
    const [ana, admin] = [await newPlayer('Ana'), await newPlayer('Admin')];
    await t.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.id));
    const booking = await book(ana, club, 'full');
    await ana.send('POST', `/api/bookings/${booking.id}/cancel`);
    await idle();
    expect((await view(ana, booking.id)).payment).toMatchObject({ refunded: 24_000, refundFailed: 0 });
    const [row] = await t.db.select({ refund: refunds, payment: payments }).from(refunds).innerJoin(payments, eq(payments.id, refunds.paymentId)).where(eq(payments.bookingId, booking.id));

    // Another club cannot say anything about this refund.
    await t.app.payments.refundFailed(row!.refund.id, 'sim_another_club');
    expect((await money(booking.id)).refunds).toEqual([[24_000, 'done']]);

    const before = t.mails.length;
    for (let i = 0; i < 2; i++) await t.app.payments.refundFailed(row!.refund.id, row!.payment.account);
    await idle();
    expect(await money(booking.id)).toMatchObject({ kept: 0, refunds: [[24_000, 'failed']] });
    expect((await view(ana, booking.id)).payment).toMatchObject({ paid: 0, refunded: 0, refundFailed: 24_000, outstanding: 0 });
    expect((await notes(ana))[0]).toEqual(['payment_refund_failed', 24_000]);
    const subjects = (email: string) => t.mails.slice(before).filter((mail) => mail.to === email).map((mail) => mail.subject);
    expect(subjects(ana.email)).toEqual(['240 lei nu au ajuns înapoi pe cardul tău']);
    expect(subjects(club.email)).toEqual(['De returnat: 240 lei pentru Ana Test']);
    expect(subjects(admin.email)).toEqual([expect.stringMatching(/^Returnare eșuată: 240 lei/)]);
    expect((await club.send('GET', '/api/club/payments')).json().payments[0]).toMatchObject({ refunded: 0, refundFailed: true });
  });

  it('does not try again when Stripe says at once that it is impossible', async () => {
    const club = await onlineClub();
    const ana = await newPlayer('Ana');
    const booking = await book(ana, club, 'full');
    const refused = vi.spyOn(t.simulated, 'refund').mockResolvedValue(false);
    await ana.send('POST', `/api/bookings/${booking.id}/cancel`);
    await idle();
    await tick();
    expect(refused).toHaveBeenCalledTimes(1);
    refused.mockRestore();
    expect((await money(booking.id)).refunds).toEqual([[24_000, 'failed']]);
    expect((await notes(ana)).map(([type]: [string]) => type)).not.toContain('payment_refunded');
  });
});

it('only lets people see and pay for their own', async () => {
  const club = await onlineClub();
  const [ana, spy] = [await newPlayer('Ana'), await newPlayer('Spion')];
  const { booking } = (await start(ana, club, 'full')).json();
  for (const path of ['checkout', 'pay', 'refresh-payment']) {
    const response = await spy.send('POST', `/api/bookings/${booking.id}/${path}`, path === 'pay' ? { what: 'share' } : undefined);
    expect([404, 409]).toContain(response.statusCode);
  }
  await spy.send('POST', `/api/bookings/${booking.id}/abandon`);
  expect((await view(ana, booking.id)).status).toBe('pending');
});
