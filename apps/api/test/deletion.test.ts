import type { DeletionPlan, Match } from '@bookpadel/shared';
import { todayIn } from '@bookpadel/shared';
import { and, eq, sql } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  accountDeletions,
  billingDetails,
  bookingPlayers,
  bookings,
  deletedIdentities,
  messages,
  payments,
  refunds,
  users,
} from '../src/db/schema.ts';
import { SimulatedProvider } from '../src/modules/payments/simulated.ts';
import { at, createClub } from './club-helpers.ts';
import { downloadData } from './export-helpers.ts';
import { createTestApp, PASSWORD, uploadForm, type TestApp } from './helpers.ts';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp({ PRIVACY_EMAIL: 'date@bookpadel.example' });
});
afterAll(() => t.close());

const MINUTE_MS = 60_000;
const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE_MS);
const idle = () => t.app.background.idle();
let counter = 0;
const letters = () => [...String(++counter).padStart(4, '0')].map((digit) => 'bcdfghjklm'[Number(digit)]).join('');

type Club = Awaited<ReturnType<typeof createClub>>;
type Player = Awaited<ReturnType<typeof newPlayer>>;
async function newPlayer() {
  const [firstName, lastName] = [`Qz${letters()}`, `Wv${letters()}`];
  const player = await t.register({ firstName, lastName });
  return { ...player, firstName, lastName, name: `${firstName} ${lastName}`, id: (await player.user()).id as string };
}
const onlineClub = () => createClub(t, {}, true);

async function book(player: Player, club: Club, payment = 'club', overrides = {}): Promise<string> {
  const { booking, checkoutUrl } = (await player.send('POST', '/api/bookings', at(club.courtId, 18, { payment, ...overrides }))).json();
  if (checkoutUrl) await swipe(player, booking.id, checkoutUrl);
  await idle();
  return booking.id;
}
async function swipe(player: Player, id: string, url: string, card = 'works') {
  await player.send('POST', `/api/simulated-payments/${url.split('/').at(-1)}`, { card });
  await player.send('POST', `/api/bookings/${id}/refresh-payment`);
  await idle();
}
async function join(organiser: Player, id: string, player: Player) {
  await organiser.send('POST', `/api/matches/${id}/invites`, { userIds: [player.id] });
  await player.send('POST', `/api/matches/${id}/respond`, { accept: true });
  await idle();
}
async function payShare(player: Player, id: string) {
  await swipe(player, id, (await player.send('POST', `/api/bookings/${id}/pay`, { what: 'share' })).json().url);
}
const pastDeadline = (id: string) =>
  t.db.update(bookings).set({ freeCancelUntil: ago(1), paymentDueAt: ago(1) }).where(eq(bookings.id, id));

const planOf = async (player: Player): Promise<DeletionPlan> => (await player.send('GET', '/api/me/deletion')).json();
async function remove(player: Player, deleteMessages = false) {
  const { version } = await planOf(player);
  const response = await player.send('POST', '/api/me/deletion', { password: PASSWORD, version, deleteMessages });
  expect(response.statusCode).toBe(204);
  await idle();
  return response;
}
const userRow = async (player: Player) => (await t.db.select().from(users).where(eq(users.id, player.id)))[0]!;
const job = async (player: Player) => (await t.db.select().from(accountDeletions).where(eq(accountDeletions.userId, player.id)))[0]!;
const identity = async (player: Player) =>
  (await t.db.select().from(deletedIdentities).where(eq(deletedIdentities.userId, player.id)))[0];
/** As if the requests that could still have been running were over. */
async function later(player: Player) {
  await t.db
    .update(accountDeletions)
    .set({ deletedAt: ago(3), nextStepAt: ago(1) })
    .where(eq(accountDeletions.userId, player.id));
  await t.app.deletion.tick();
  await idle();
}
async function money(id: string, player: Player) {
  const rows = await t.db.select().from(payments).where(and(eq(payments.bookingId, id), eq(payments.payerId, player.id)));
  const back = await t.db
    .select({ amount: refunds.amount })
    .from(refunds)
    .innerJoin(payments, eq(payments.id, refunds.paymentId))
    .where(and(eq(payments.bookingId, id), eq(payments.payerId, player.id)));
  const total = (list: { amount: number }[]) => list.reduce((sum, row) => sum + row.amount, 0);
  return { refunded: total(back), charged: total(rows.filter((row) => row.kind === 'auto' && row.status === 'paid')) };
}

/** Every value in every table, to find what was left behind. */
async function wholeDatabase(): Promise<Record<string, string>> {
  const [tables] = (await t.db.execute(sql`show tables`)) as unknown as [Record<string, string>[]];
  const all: Record<string, string> = {};
  for (const table of tables.map((row) => Object.values(row)[0]!)) {
    const [rows] = (await t.db.execute(sql`select * from ${sql.identifier(table)}`)) as unknown as [unknown[]];
    all[table] = JSON.stringify(rows);
  }
  return all;
}
async function tablesWith(...values: string[]): Promise<string[]> {
  const all = await wholeDatabase();
  return Object.keys(all).filter((table) => values.some((value) => all[table]!.includes(value))).sort();
}

describe('deleting an account', () => {
  it('leaves no name, address or detail of theirs in any table', async () => {
    const [me, friend, other] = [await newPlayer(), await newPlayer(), await newPlayer()];
    const club = await createClub(t);
    await me.send('PATCH', '/api/me', { level: 5.5, preferredSide: 'left' });
    await me.send('PUT', '/api/billing/person', { county: 'CJ', city: `Oras${me.firstName}`, address: `Strada ${me.lastName}` });
    await me.send('PUT', `/api/players/${friend.id}/friend`);
    await friend.send('PUT', `/api/players/${me.id}/friend`);
    await me.send('PUT', `/api/players/${other.id}/block`);
    await me.send('PUT', `/api/clubs/${club.clubId}/favourite`);
    await me.send('POST', `/api/conversations/with/${friend.id}`, { body: 'salut' });
    const id = await book(me, club);
    await join(me, id, friend);
    await me.send('POST', `/api/matches/${id}/guests`, { name: `Musafir${me.firstName}` });
    await t.client().send('POST', '/api/auth/forgot-password', { email: me.email });
    await idle();
    expect(await tablesWith(me.firstName)).toEqual(expect.arrayContaining(['billing_details', 'booking_players', 'notifications', 'users']));
    const { passwordHash } = await userRow(me);

    await remove(me);
    await later(me);
    expect(await tablesWith(me.firstName, me.lastName, me.email, passwordHash!)).toEqual([]);
    expect(await userRow(me)).toMatchObject({ status: 'deleted', firstName: '', lastName: '', passwordHash: null, avatarFile: null });
  });

  it('removes the photo’s file', async () => {
    const me = await newPlayer();
    const form = uploadForm(await sharp({ create: { width: 40, height: 40, channels: 3, background: '#336699' } }).png().toBuffer());
    await me.send('PUT', '/api/me/avatar', form.payload, form.headers);
    const url = (await me.user()).avatarUrl as string;
    expect((await t.client().send('GET', url)).statusCode).toBe(200);
    await remove(me);
    expect((await t.client().send('GET', url)).statusCode).toBe(404);
  });

  it('logs out everywhere, and the address is free again', async () => {
    const me = await newPlayer();
    const elsewhere = t.client();
    await elsewhere.send('POST', '/api/auth/login', { email: me.email, password: PASSWORD });
    const response = await remove(me);
    expect(response.cookies.find(({ name }) => name === 'bp_session')?.value).toBe('');
    expect(await elsewhere.user()).toBeNull();
    const login = await t.client().send('POST', '/api/auth/login', { email: me.email, password: PASSWORD });
    expect(login.json().error.code).toBe('invalid_credentials');
    const placeholder = await t.client().send('POST', '/api/auth/login', { email: (await userRow(me)).email, password: PASSWORD });
    expect(placeholder.statusCode).toBe(401);

    const mailsBefore = t.mails.length;
    await t.client().send('POST', '/api/auth/forgot-password', { email: me.email });
    await idle();
    expect(t.mails).toHaveLength(mailsBefore);

    const again = t.client();
    const form = { accountType: 'player', firstName: 'Nou', lastName: 'Cont', email: me.email, locale: 'ro' };
    await again.send('POST', '/api/auth/register', form);
    await idle();
    const token = t.tokenFromLastMail(me.email);
    expect((await again.send('POST', '/api/auth/complete-registration', { token, password: PASSWORD })).statusCode).toBe(201);
    expect((await again.user()).id).not.toBe(me.id);
  });

  it('needs the password and what they saw', async () => {
    const me = await newPlayer();
    const { version } = await planOf(me);
    const wrong = await me.send('POST', '/api/me/deletion', { password: 'not the password', version, deleteMessages: false });
    expect(wrong.json().error.code).toBe('wrong_password');

    await book(me, await createClub(t));
    const stale = await me.send('POST', '/api/me/deletion', { password: PASSWORD, version, deleteMessages: false });
    expect(stale.json().error.code).toBe('deletion_changed');
    expect((await userRow(me)).status).toBe('active');
  });

  it('is no second way to guess the password', async () => {
    const me = await newPlayer();
    const body = { password: 'not the password', version: 'x', deleteMessages: false };
    for (let i = 0; i < 10; i++) expect((await me.send('POST', '/api/me/deletion', body)).statusCode).toBe(400);
    expect((await me.send('POST', '/api/me/export', { password: PASSWORD })).statusCode).toBe(429);
  });

  it('is only for players, and for who is logged in', async () => {
    const club = await createClub(t);
    expect((await club.send('GET', '/api/me/deletion')).statusCode).toBe(403);
    expect((await club.send('POST', '/api/me/deletion', { password: PASSWORD, version: 'x', deleteMessages: false })).statusCode).toBe(403);
    expect((await t.client().send('GET', '/api/me/deletion')).statusCode).toBe(401);
  });

  it('refuses a request from another website', async () => {
    const me = await newPlayer();
    const body = { password: PASSWORD, version: (await planOf(me)).version, deleteMessages: false };
    const response = await me.send('POST', '/api/me/deletion', body, { origin: 'https://elsewhere.example', host: 'localhost' });
    expect(response.statusCode).toBe(403);
    expect((await userRow(me)).status).toBe('active');
  });

  it('works once when sent twice at the same moment', async () => {
    const me = await newPlayer();
    const body = { password: PASSWORD, version: (await planOf(me)).version, deleteMessages: false };
    const answers = await Promise.all([1, 2].map(() => me.send('POST', '/api/me/deletion', body)));
    expect(answers.map((answer) => answer.statusCode).sort()).toEqual([204, 401]);
  });

  it('cannot be followed by a booking that was already on its way', async () => {
    const me = await newPlayer();
    const club = await createClub(t);
    const body = { password: PASSWORD, version: (await planOf(me)).version, deleteMessages: false };
    const [booked, deleted] = await Promise.all([
      me.send('POST', '/api/bookings', at(club.courtId, 18)),
      me.send('POST', '/api/me/deletion', body),
    ]);
    await idle();
    if (deleted.statusCode !== 204) return expect(deleted.json().error.code).toBe('deletion_changed');
    await later(me);
    const left = await t.db.select().from(bookings).where(and(eq(bookings.organiserId, me.id), eq(bookings.status, 'confirmed')));
    expect(left).toEqual([]);
    expect([201, 401, 404]).toContain(booked.statusCode);
  });

  it('wipes what a request that was still running wrote afterwards', async () => {
    const me = await newPlayer();
    await remove(me);
    expect((await job(me)).erasedAt).toBeNull();
    await t.db.update(users).set({ firstName: me.firstName, avatarFile: 'late.webp' }).where(eq(users.id, me.id));
    await t.db.insert(billingDetails).values({ userId: me.id, person: { county: 'CJ', city: me.lastName, address: null } as never });
    await later(me);
    expect(await tablesWith(me.firstName, me.lastName)).toEqual([]);
    expect((await job(me)).erasedAt).not.toBeNull();
    expect((await job(me)).completedAt).not.toBeNull();
  });

  it('can never be undone by lifting a suspension', async () => {
    const [me, admin] = [await newPlayer(), await newPlayer()];
    await t.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.id));
    await remove(me);
    for (const suspended of [false, true]) {
      expect((await admin.send('PUT', `/api/admin/players/${me.id}/suspended`, { suspended })).statusCode).toBe(404);
    }
    expect((await userRow(me)).status).toBe('deleted');
  });

  it('gets no email afterwards, also from what others do', async () => {
    const [me, club] = [await newPlayer(), await createClub(t)];
    const id = await book(me, club);
    // Being played: it stays, and the club can still cancel it.
    await t.db.update(bookings).set({ startsAt: ago(30), endsAt: ago(-60) }).where(eq(bookings.id, id));
    await remove(me);
    const before = t.mails.length;
    expect((await club.send('POST', `/api/club/calendar/${id}/cancel`, { reason: 'Ploaie' })).statusCode).toBe(204);
    await idle();
    expect(t.mails.slice(before).filter((mail) => mail.to === me.email || mail.to.endsWith('@deleted.invalid'))).toEqual([]);
  });

  it('sends one last email that says what is kept', async () => {
    const me = await newPlayer();
    await book(me, await onlineClub(), 'full');
    const before = t.mails.length;
    await remove(me);
    const mine = t.mails.slice(before).filter((mail) => mail.to === me.email);
    const last = mine.find((mail) => mail.subject === 'Contul tău BookPadel a fost șters')!;
    for (const part of ['3 ani', '1 iulie', '6 luni', 'date@bookpadel.example', 'ANSPDCP']) expect(last.text).toContain(part);
    expect(t.mails.slice(before).filter((mail) => mail.to.endsWith('@deleted.invalid'))).toEqual([]);
  });
});

// ---- The summary is what happens

interface World {
  me: Player;
  other: Player;
  club: Club;
}
const CASES: Record<string, { make: (world: World) => Promise<string>; expected: { refund: number; charge: number } }> = {
  'a split booking in time': {
    make: async ({ me, club }) => book(me, club, 'split'),
    expected: { refund: 6_000, charge: 0 },
  },
  'a split booking too late': {
    make: async ({ me, club }) => {
      const id = await book(me, club, 'split');
      await t.db.update(bookings).set({ freeCancelUntil: ago(1) }).where(eq(bookings.id, id));
      return id;
    },
    expected: { refund: 0, charge: 18_000 },
  },
  'a split booking where another paid, too late': {
    make: async ({ me, other, club }) => {
      const id = await book(me, club, 'split');
      await join(me, id, other);
      await payShare(other, id);
      await t.db.update(bookings).set({ freeCancelUntil: ago(1) }).where(eq(bookings.id, id));
      return id;
    },
    expected: { refund: 0, charge: 12_000 },
  },
  'a fully paid booking in time': {
    make: async ({ me, club }) => book(me, club, 'full'),
    expected: { refund: 24_000, charge: 0 },
  },
  'a fully paid booking too late': {
    make: async ({ me, club }) => {
      const id = await book(me, club, 'full');
      await t.db.update(bookings).set({ freeCancelUntil: ago(1) }).where(eq(bookings.id, id));
      return id;
    },
    expected: { refund: 0, charge: 0 },
  },
  'a booking to pay at the club': {
    make: async ({ me, club }) => book(me, club),
    expected: { refund: 0, charge: 0 },
  },
  'their paid part of another’s match, in time': {
    make: async ({ me, other, club }) => {
      const id = await book(other, club, 'split');
      await join(other, id, me);
      await payShare(me, id);
      return id;
    },
    expected: { refund: 6_000, charge: 0 },
  },
  'their paid part of another’s match, too late': {
    make: async ({ me, other, club }) => {
      const id = await book(other, club, 'split');
      await join(other, id, me);
      await payShare(me, id);
      await pastDeadline(id);
      return id;
    },
    expected: { refund: 0, charge: 0 },
  },
};

describe('what the summary says is what happens', () => {
  it.each(Object.keys(CASES))('with %s', async (name) => {
    const { make, expected } = CASES[name]!;
    const world = { me: await newPlayer(), other: await newPlayer(), club: await onlineClub() };
    const id = await make(world);
    const plan = await planOf(world.me);
    const lines = [...plan.cancels, ...plan.leaves];
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ id, clubName: world.club.name, refund: expected.refund });
    expect((lines[0] as { charge?: number }).charge ?? 0).toBe(expected.charge);

    await remove(world.me);
    await t.app.payments.tick();
    await idle();
    expect(await money(id, world.me)).toEqual({ refunded: expected.refund, charged: expected.charge });
    const [booking] = await t.db.select().from(bookings).where(eq(bookings.id, id));
    if (booking!.organiserId === world.me.id) expect(booking).toMatchObject({ status: 'cancelled', cancelledBy: 'player' });
    else {
      const mine = await t.db.select().from(bookingPlayers).where(and(eq(bookingPlayers.bookingId, id), eq(bookingPlayers.userId, world.me.id)));
      expect(mine).toEqual([]);
    }
  });

  it('keeps the rules of the moment of deleting when finishing takes longer', async () => {
    const [me, club] = [await newPlayer(), await onlineClub()];
    const id = await book(me, club, 'full');
    const close = vi.spyOn(t.app.payments, 'refundAll').mockRejectedValueOnce(new Error('down'));
    await remove(me);
    close.mockRestore();
    expect((await t.db.select().from(bookings).where(eq(bookings.id, id)))[0]!.status).toBe('confirmed');
    expect((await job(me)).attempts).toBe(1);

    // Meanwhile the deadline passes: they deleted in time.
    await t.db.update(accountDeletions).set({ deletedAt: ago(30), nextStepAt: ago(1) }).where(eq(accountDeletions.userId, me.id));
    await t.db.update(bookings).set({ freeCancelUntil: ago(10) }).where(eq(bookings.id, id));
    await t.app.deletion.tick();
    await idle();
    expect((await t.db.select().from(bookings).where(eq(bookings.id, id)))[0]!.status).toBe('cancelled');
    expect((await money(id, me)).refunded).toBe(24_000);
    expect((await job(me)).attempts).toBe(0);
  });

  it('does not stop at one booking that cannot be cancelled', async () => {
    const [me, club] = [await newPlayer(), await createClub(t)];
    const first = await book(me, club);
    const second = await book(me, club, 'club', { courtId: club.smallCourtId });
    const followUp = vi.spyOn(t.app.payments, 'followUp').mockImplementationOnce(() => {
      throw new Error('down');
    });
    await remove(me);
    followUp.mockRestore();
    for (const id of [first, second]) {
      expect((await t.db.select().from(bookings).where(eq(bookings.id, id)))[0]!.status).toBe('cancelled');
    }
  });

  it('gives back a court that only waited for its first payment', async () => {
    const [me, club] = [await newPlayer(), await onlineClub()];
    const { booking } = (await me.send('POST', '/api/bookings', at(club.courtId, 18, { payment: 'full' }))).json();
    expect((await planOf(me)).cancels).toEqual([]);
    await remove(me);
    expect((await t.db.select().from(bookings).where(eq(bookings.id, booking.id)))[0]!.status).toBe('expired');
  });

  it('shows again when such a court turns out to be paid', async () => {
    const [me, club] = [await newPlayer(), await onlineClub()];
    const { booking, checkoutUrl } = (await me.send('POST', '/api/bookings', at(club.courtId, 18, { payment: 'split' }))).json();
    const { version } = await planOf(me);
    // Paid on the provider's page, and they did not come back.
    await me.send('POST', `/api/simulated-payments/${checkoutUrl.split('/').at(-1)}`, { card: 'works' });
    const response = await me.send('POST', '/api/me/deletion', { password: PASSWORD, version, deleteMessages: false });
    await idle();
    expect(response.json().error.code).toBe('deletion_changed');
    expect((await planOf(me)).cancels).toMatchObject([{ id: booking.id, refund: 6_000 }]);
  });

  it('is never refused for what is owed', async () => {
    const [me, club] = [await newPlayer(), await onlineClub()];
    const id = await book(me, club, 'split');
    await t.db.update(bookings).set({ paymentState: 'overdue', paymentDueAt: ago(1), freeCancelUntil: ago(1), startsAt: ago(120), endsAt: ago(30) }).where(eq(bookings.id, id));
    expect((await planOf(me)).owed).toMatchObject([{ id, amount: 18_000 }]);
    await remove(me);
    expect((await t.db.select().from(bookings).where(eq(bookings.id, id)))[0]).toMatchObject({ paymentState: 'overdue', status: 'confirmed' });
  });
});

describe('what others see', () => {
  async function friendsInAMatch() {
    const [me, other] = [await newPlayer(), await newPlayer()];
    const club = await createClub(t);
    const id = await book(other, club);
    await join(other, id, me);
    const { conversationId } = (await me.send('POST', `/api/conversations/with/${other.id}`, { body: 'MY-WORDS' })).json().message;
    await other.send('POST', `/api/conversations/${conversationId}/messages`, { body: 'THEIR-WORDS' });
    await idle();
    return { me, other, club, id, conversationId: conversationId as string };
  }

  it('the conversation, whole and without the name', async () => {
    const { me, other, conversationId } = await friendsInAMatch();
    await remove(me);
    const list = (await other.send('GET', '/api/conversations')).json().conversations;
    const direct = list.find((item: { id: string }) => item.id === conversationId);
    expect(direct).toMatchObject({ isBlocked: true, other: { id: me.id, firstName: '', lastName: '', avatarUrl: null } });
    const history = (await other.send('GET', `/api/conversations/${conversationId}/messages`)).json().messages;
    expect(history).toMatchObject([
      { body: 'MY-WORDS', isDeleted: false, sender: { firstName: '', lastName: '' } },
      { body: 'THEIR-WORDS', sender: { firstName: other.firstName } },
    ]);
    const write = await other.send('POST', `/api/conversations/${conversationId}/messages`, { body: 'still there?' });
    expect(write.json().error.code).toBe('cannot_contact');
  });

  it('a first message nobody answered stays, so that it can be reported', async () => {
    const [me, other] = [await newPlayer(), await newPlayer()];
    await me.send('POST', `/api/conversations/with/${other.id}`, { body: 'NASTY' });
    await remove(me);
    expect((await other.send('GET', '/api/conversations')).json().conversations).toMatchObject([{ request: 'received', other: { firstName: '' } }]);
    expect((await other.send('POST', `/api/players/${me.id}/report`, { reason: 'abuse', details: '' })).statusCode).toBe(204);
  });

  it('their messages taken away, which a report still has', async () => {
    const { me, other, conversationId } = await friendsInAMatch();
    await remove(me, true);
    const history = (await other.send('GET', `/api/conversations/${conversationId}/messages`)).json().messages;
    expect(history).toMatchObject([{ body: '', isDeleted: true }, { body: 'THEIR-WORDS', isDeleted: false }]);
    expect(JSON.stringify((await other.send('GET', '/api/conversations')).json())).not.toContain('MY-WORDS');
    expect(JSON.stringify(await downloadData(other))).not.toContain('MY-WORDS');

    const admin = await newPlayer();
    await t.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.id));
    await other.send('POST', `/api/players/${me.id}/report`, { reason: 'abuse', details: 'înainte să fugă' });
    const { reports } = (await admin.send('GET', '/api/admin/reports')).json();
    expect(reports.find((report: { reported: { id: string } }) => report.reported.id === me.id)).toMatchObject({
      reported: { name: '', email: '', isDeleted: true },
      messages: [{ body: 'MY-WORDS', isFromReported: true }, { body: 'THEIR-WORDS' }],
    });
  });

  it('does not hide the messages of the others', async () => {
    const { me, other } = await friendsInAMatch();
    await remove(me, true);
    const hidden = await t.db.select().from(messages).where(eq(messages.senderId, other.id));
    expect(hidden.every((message) => message.hiddenAt === null)).toBe(true);
  });

  it('a match they played stays, with their spot', async () => {
    const { me, other, club, id } = await friendsInAMatch();
    await t.db.update(bookings).set({ startsAt: ago(200), endsAt: ago(110) }).where(eq(bookings.id, id));
    await remove(me);
    const match: Match = (await other.send('GET', `/api/bookings/${id}`)).json().booking;
    expect(match.players.map((entry) => entry.player?.firstName)).toEqual([other.firstName, '']);
    expect(match.freeSpots).toBe(2);
    const day = todayIn('Europe/Bucharest', ago(200));
    const calendar = (await club.send('GET', `/api/club/calendar?date=${day}`)).json().entries;
    expect(calendar.find((entry: { id: string }) => entry.id === id)).toMatchObject({ players: [''] });
  });

  it('their cancelled booking, without their address or name', async () => {
    const [me, club] = [await newPlayer(), await createClub(t)];
    await book(me, club);
    const before = t.mails.length;
    await remove(me);
    const toClub = t.mails.slice(before).filter((mail) => mail.to === club.email);
    expect(toClub).toHaveLength(1);
    expect(toClub[0]!.text).toContain('Jucător șters');
    expect(toClub[0]!.text).not.toContain(me.firstName);
  });

  it('the club’s calendar does not give their placeholder address', async () => {
    const [me, club] = [await newPlayer(), await createClub(t)];
    const id = await book(me, club);
    await t.db.update(bookings).set({ startsAt: ago(200), endsAt: ago(110) }).where(eq(bookings.id, id));
    await remove(me);
    const day = todayIn('Europe/Bucharest', ago(200));
    const entries = (await club.send('GET', `/api/club/calendar?date=${day}`)).json().entries;
    expect(entries.find((entry: { id: string }) => entry.id === id)).toMatchObject({ customerName: '', customerContact: null });
  });

  it('no profile, search, friend or name in notifications', async () => {
    const [me, other] = [await newPlayer(), await newPlayer()];
    await me.send('PUT', `/api/players/${other.id}/friend`);
    await idle();
    await remove(me);
    expect((await other.send('GET', `/api/players/${me.id}`)).statusCode).toBe(404);
    expect((await other.send('GET', `/api/players?q=${me.firstName}`)).json().players).toEqual([]);
    expect((await other.send('GET', '/api/players/friends')).json().received).toEqual([]);
    expect((await other.send('GET', '/api/inbox/notifications')).json().notifications).toMatchObject([{ actor: { id: me.id, name: '' } }]);
  });

  it('an invitation or request of theirs is gone', async () => {
    const [me, organiser] = [await newPlayer(), await newPlayer()];
    const id = await book(organiser, await createClub(t));
    await organiser.send('POST', `/api/matches/${id}/invites`, { userIds: [me.id] });
    await remove(me);
    expect((await organiser.send('GET', `/api/bookings/${id}`)).json().booking.players).toHaveLength(1);
  });

  it('their name in others’ downloads is ours', async () => {
    const { me, other } = await friendsInAMatch();
    await remove(me);
    const data = await downloadData(other);
    expect(data['messages.json'].conversations).toContainEqual(expect.objectContaining({ with: 'Jucător șters' }));
    expect(JSON.stringify(data)).not.toContain(me.firstName);
  });
});

describe('money of a deleted player', () => {
  it('keeps who paid, apart, and only for those who paid', async () => {
    const [payer, free] = [await newPlayer(), await newPlayer()];
    await book(payer, await onlineClub(), 'full');
    await book(free, await createClub(t));
    await remove(payer);
    await remove(free);
    expect(await identity(payer)).toMatchObject({ email: payer.email, firstName: payer.firstName });
    expect(await identity(free)).toBeUndefined();
    await later(payer);
    expect(await tablesWith(payer.email)).toEqual(['deleted_identities']);
  });

  it('forgets who only opened a payment page, once it is closed', async () => {
    const [me, club] = [await newPlayer(), await onlineClub()];
    await me.send('POST', '/api/bookings', at(club.courtId, 18, { payment: 'full' }));
    await remove(me);
    await later(me);
    expect(await identity(me)).toBeUndefined();
    expect(await tablesWith(me.email, me.firstName)).toEqual([]);
  });

  it('keeps a requested invoice for the club, and the receipts without the name', async () => {
    const [me, club] = [await newPlayer(), await onlineClub()];
    await me.send('PUT', '/api/billing/person', { county: 'CJ', city: 'Cluj-Napoca', address: '' });
    const id = await book(me, club, 'full', { billTo: 'person' });
    await t.db.update(bookings).set({ startsAt: ago(200), endsAt: ago(110) }).where(eq(bookings.id, id));
    await remove(me);

    const invoice = (await club.send('GET', '/api/club/invoices')).json().todo[0];
    expect(invoice.buyer.name).toBe(me.name);
    const today = todayIn('Europe/Bucharest');
    const receipts = await club.send('GET', `/api/club/payments/receipts?from=${today}&to=${today}`);
    expect(receipts.json().days[0].lines[0].payerName).toBe('');
    const csv = await club.send('GET', `/api/club/payments/receipts.csv?from=${today}&to=${today}`);
    expect(csv.body).toContain('Jucător șters');

    const before = t.mails.length;
    await club.send('PUT', `/api/club/invoices/${invoice.id}`, { number: 'DEL-1', version: invoice.version });
    await idle();
    const mail = t.mails.slice(before).find((item) => item.to === me.email)!;
    expect(mail.text).toContain('DEL-1');
    expect(mail.text).not.toContain('/bookings/');
  });

  it('tells the club who to pay back when a refund fails', async () => {
    const [me, club] = [await newPlayer(), await onlineClub()];
    await book(me, club, 'full');
    const refund = vi.spyOn(SimulatedProvider.prototype, 'refund').mockResolvedValue(false);
    const before = t.mails.length;
    await remove(me);
    await t.app.payments.tick();
    await idle();
    refund.mockRestore();

    const mails = t.mails.slice(before);
    expect(mails.find((mail) => mail.to === club.email && mail.subject.startsWith('De returnat'))!.text).toContain(me.name);
    expect(mails.filter((mail) => mail.to === me.email && mail.subject.includes('nu au ajuns'))).toHaveLength(1);
    expect((await club.send('GET', '/api/club/payments')).json().payments).toMatchObject([{ payerName: me.name }]);
  });

  it('asks them to pay the club when the saved card fails', async () => {
    const [me, club] = [await newPlayer(), await onlineClub()];
    const { booking, checkoutUrl } = (await me.send('POST', '/api/bookings', at(club.courtId, 18, { payment: 'split' }))).json();
    await swipe(me, booking.id, checkoutUrl, 'fails_later');
    await t.db.update(bookings).set({ freeCancelUntil: ago(1) }).where(eq(bookings.id, booking.id));
    const before = t.mails.length;
    await remove(me);
    await t.app.payments.tick();
    await idle();
    expect((await t.db.select().from(bookings).where(eq(bookings.id, booking.id)))[0]!.paymentState).toBe('overdue');
    const mail = t.mails.slice(before).find((item) => item.to === me.email && item.subject.includes('de plătit'))!;
    expect(mail.text).toContain('Plătește direct clubului');
    expect(mail.text).not.toContain('/bookings/');
  });
});
