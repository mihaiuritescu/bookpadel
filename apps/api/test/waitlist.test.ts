import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookings, users, waitlistEntries } from '../src/db/schema.ts';
import { at, createClub, day, h } from './club-helpers.ts';
import { unzip } from './export-helpers.ts';
import { createTestApp, PASSWORD, type TestApp } from './helpers.ts';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

type Club = Awaited<ReturnType<typeof createClub>>;
type Player = Awaited<ReturnType<TestApp['register']>>;
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);

/** What the player is shown for the time: 100 lei an hour until 14:00, 160 after. */
function priceOf(start: number, duration: number) {
  let total = 0;
  for (let minute = h(start); minute < h(start) + duration; minute += 30) total += minute < h(14) ? 5_000 : 8_000;
  return total;
}

/** Books both courts of the club at the same time, so that nothing is free then. */
async function fillAt(club: Club, start: number, duration = 90) {
  const ids: string[] = [];
  const players: Player[] = [];
  for (const courtId of [club.courtId, club.smallCourtId]) {
    const player = await t.register();
    const response = await player.send('POST', '/api/bookings', {
      courtId, date: day, start: h(start), duration, payment: 'club', expectedPrice: priceOf(start, duration),
    });
    expect(response.statusCode).toBe(201);
    ids.push(response.json().booking.id);
    players.push(player);
  }
  return { ids, players };
}
const idOf = async (player: Player) => (await t.db.select({ id: users.id }).from(users).where(eq(users.email, player.email)))[0]!.id;
const join = (player: Player, club: Club, start: number, duration = 90, date = day) =>
  player.send('POST', '/api/waitlist', { clubId: club.clubId, date, start: h(start), duration });
const entries = async (player: Player) => (await player.send('GET', '/api/waitlist')).json().entries;
const told = (player: Player) => t.mails.filter((mail) => mail.to === player.email && /free|liber/i.test(mail.subject));
const notificationsOf = async (player: Player) => (await player.send('GET', '/api/inbox/notifications')).json().notifications;

describe('joining', () => {
  it('is for players, and only for a time with no free court', async () => {
    const club = await createClub(t);
    const waiting = await t.register();
    expect((await t.client().send('POST', '/api/waitlist', { clubId: club.clubId, date: day, start: h(18), duration: 90 })).statusCode).toBe(401);
    expect((await join(club as never, club, 18)).statusCode).toBe(403);

    // A court is free.
    const free = await join(waiting, club, 18);
    expect(free.statusCode).toBe(409);
    expect(free.json().error.code).toBe('slot_free');

    // One of two courts taken is still a free court.
    const booked = await t.register();
    await booked.send('POST', '/api/bookings', at(club.courtId, 18));
    expect((await join(waiting, club, 18)).json().error.code).toBe('slot_free');
    await booked.send('POST', '/api/bookings', at(club.smallCourtId, 18));
    expect((await join(waiting, club, 18)).statusCode).toBe(201);
  });

  it('works once every court is taken, and joining twice is the same as once', async () => {
    const club = await createClub(t);
    await fillAt(club, 18);
    const waiting = await t.register();
    const first = await join(waiting, club, 18);
    expect(first.statusCode).toBe(201);
    expect(first.json().entry).toMatchObject({ clubId: club.clubId, clubName: club.name, date: day, start: h(18), duration: 90, notified: false });
    const second = await join(waiting, club, 18);
    expect(second.statusCode).toBe(201);
    expect(second.json().entry.id).toBe(first.json().entry.id);
    expect(await entries(waiting)).toHaveLength(1);
    // Lengths and starts that overlap the taken time are other entries.
    expect((await join(waiting, club, 18, 60)).statusCode).toBe(201);
    expect(await entries(waiting)).toHaveLength(2);
    // Others cannot see or remove them.
    const other = await t.register();
    expect(await entries(other)).toEqual([]);
    await other.send('DELETE', `/api/waitlist/${first.json().entry.id}`);
    expect(await entries(waiting)).toHaveLength(2);
    expect((await waiting.send('DELETE', `/api/waitlist/${first.json().entry.id}`)).statusCode).toBe(204);
    expect((await waiting.send('DELETE', `/api/waitlist/${first.json().entry.id}`)).statusCode).toBe(204);
    expect(await entries(waiting)).toHaveLength(1);
  });

  it('refuses times that cannot be booked at all', async () => {
    const club = await createClub(t);
    const waiting = await t.register();
    const code = async (response: Awaited<ReturnType<typeof join>>) => response.json().error.code;
    // Closed, so there is nothing to wait for.
    expect(await code(await join(waiting, club, 3))).toBe('slot_unavailable');
    // Further ahead than the club takes bookings, and already past.
    expect(await code(await join(waiting, club, 18, 90, '2099-01-01'))).toBe('slot_unavailable');
    expect(await code(await join(waiting, club, 18, 90, '2020-01-01'))).toBe('slot_unavailable');
    // A length the club does not offer is not a valid request.
    expect((await join(waiting, club, 18, 45)).statusCode).toBe(400);
    expect((await waiting.send('POST', '/api/waitlist', { clubId: 'nowhere', date: day, start: h(18), duration: 90 })).statusCode).toBe(404);
  });

  it('stops at 10 times for a player and 25 players for a time', async () => {
    const club = await createClub(t);
    await fillAt(club, 10, 120);
    await fillAt(club, 12, 120);
    const waiting = await t.register();
    const times: [number, number][] = [];
    for (const start of [10, 10.5, 11, 11.5]) for (const duration of [60, 90, 120]) times.push([start, duration]);
    for (const [start, duration] of times.slice(0, 10)) expect((await join(waiting, club, start, duration)).statusCode).toBe(201);
    const over = await join(waiting, club, ...times[10]!);
    expect(over.statusCode).toBe(409);
    expect(over.json().error.code).toBe('waitlist_limit');
    // The same entry again is not a new one.
    expect((await join(waiting, club, ...times[0]!)).statusCode).toBe(201);

    for (let i = 0; i < 24; i++) expect((await join(await t.register(), club, 10, 120)).statusCode).toBe(201);
    // 25 are waiting for 10:00 now, with the first player.
    const last = await join(await t.register(), club, 10, 120);
    expect(last.statusCode).toBe(409);
    expect(last.json().error.code).toBe('waitlist_full');
  });

  it('never lets more than 25 in, whoever is quicker', async () => {
    const club = await createClub(t);
    await fillAt(club, 18);
    const players = await Promise.all(Array.from({ length: 30 }, () => t.register()));
    const answers = await Promise.all(players.map((player) => join(player, club, 18)));
    expect(answers.filter((answer) => answer.statusCode === 201)).toHaveLength(25);
    expect(answers.filter((answer) => answer.statusCode === 409).map((answer) => answer.json().error.code)).toEqual(Array(5).fill('waitlist_full'));
    expect(await t.db.select().from(waitlistEntries).where(eq(waitlistEntries.clubId, club.clubId))).toHaveLength(25);
  });

  it('lists the time as one to wait for in the availability', async () => {
    const club = await createClub(t);
    await fillAt(club, 18);
    const visitor = t.client();
    const { full } = (await visitor.send('GET', `/api/clubs/${club.clubId}/availability?date=${day}`)).json();
    expect(full).toContainEqual({ start: h(18), duration: 90 });
    expect(full).toContainEqual({ start: h(17.5), duration: 60 });
    expect(full).not.toContainEqual({ start: h(16), duration: 60 });
    // Where a court is free there is nothing to wait for, and before the club opens nothing to book.
    expect(full).not.toContainEqual({ start: h(3), duration: 60 });
  });
});

describe('telling the players', () => {
  it('tells everyone waiting, once, when a court is given back, and again the next time', async () => {
    const club = await createClub(t);
    const { ids, players } = await fillAt(club, 18);
    const [ana, vlad] = [await t.register(), await t.register()];
    await join(ana, club, 18);
    await join(vlad, club, 18);
    // Another length of the same start is the same news.
    await join(vlad, club, 18, 60);

    await t.app.waitlist.tick();
    expect(told(ana)).toHaveLength(0);

    await players[0]!.send('POST', `/api/bookings/${ids[0]}/cancel`);
    await t.app.waitlist.tick();
    await t.app.background.idle();
    for (const player of [ana, vlad]) {
      expect(told(player)).toHaveLength(1);
      const [news] = await notificationsOf(player);
      expect(news).toMatchObject({ type: 'waitlist_free', waitlist: { clubId: club.clubId, clubName: club.name, date: day, start: h(18), duration: 90 } });
    }
    const mail = told(ana)[0]!;
    expect(mail.text).toContain(`/clubs/${club.clubId}?date=${day}&start=${h(18)}&duration=90`);
    expect(mail.text).toMatch(/nu este ținut pentru tine/);
    expect((await entries(ana))[0]).toMatchObject({ notified: true });

    // Nothing more while the court stays free.
    await t.app.waitlist.tick();
    expect(told(ana)).toHaveLength(1);

    // Somebody else books it: full again, so the next cancellation is news again.
    const quick = await t.register();
    const taken = await quick.send('POST', '/api/bookings', at(club.courtId, 18));
    expect(taken.statusCode).toBe(201);
    await t.app.waitlist.tick();
    expect((await entries(ana))[0]).toMatchObject({ notified: false });
    await quick.send('POST', `/api/bookings/${taken.json().booking.id}/cancel`);
    await t.app.waitlist.tick();
    await t.app.background.idle();
    expect(told(ana)).toHaveLength(2);
  });

  it('notices a court that the club gives back', async () => {
    const club = await createClub(t);
    const { ids } = await fillAt(club, 18);
    const ana = await t.register();
    await join(ana, club, 18);
    expect((await club.send('POST', `/api/club/calendar/${ids[1]}/cancel`, { reason: null })).statusCode).toBe(204);
    await t.app.waitlist.tick();
    await t.app.background.idle();
    expect(told(ana)).toHaveLength(1);
  });

  it('notices a payment page that ran out', async () => {
    const club = await createClub(t, {}, true);
    const online = async (courtId: string) => {
      const player = await t.register();
      const response = await player.send('POST', '/api/bookings', {
        ...at(courtId, 18), payment: 'full', expectedPrice: priceOf(18, 90),
      });
      expect(response.statusCode).toBe(201);
      return response.json().booking.id as string;
    };
    const held = await online(club.courtId);
    await fillCourt(club.smallCourtId);
    const ana = await t.register();
    expect((await join(ana, club, 18)).statusCode).toBe(201);
    await t.db.update(bookings).set({ holdUntil: ago(1) }).where(eq(bookings.id, held));
    await t.app.payments.tick();
    await t.app.waitlist.tick();
    await t.app.background.idle();
    expect(told(ana)).toHaveLength(1);
  });

  it('forgets whoever has a match at that time, whoever started, and whoever is suspended is not told', async () => {
    const club = await createClub(t);
    const { ids, players } = await fillAt(club, 18);
    const [ana, vlad, mara] = [await t.register(), await t.register(), await t.register()];
    for (const player of [ana, vlad, mara]) await join(player, club, 18);
    // Ana plays at 18:30 somewhere else, with a booking that overlaps.
    const other = await createClub(t);
    expect((await ana.send('POST', '/api/bookings', { ...at(other.courtId, 18.5), duration: 60, expectedPrice: priceOf(18.5, 60) })).statusCode).toBe(201);
    await t.db.update(users).set({ status: 'suspended' }).where(eq(users.id, await idOf(mara)));
    await t.db.update(waitlistEntries).set({ startsAt: ago(10) }).where(eq(waitlistEntries.userId, await idOf(vlad)));

    await players[0]!.send('POST', `/api/bookings/${ids[0]}/cancel`);
    await t.app.waitlist.tick();
    await t.app.background.idle();
    expect(told(ana)).toHaveLength(0);
    expect(told(vlad)).toHaveLength(0);
    expect(told(mara)).toHaveLength(0);
    expect(await entries(ana)).toEqual([]);
    expect(await t.db.select().from(waitlistEntries).where(eq(waitlistEntries.userId, await idOf(vlad)))).toEqual([]);
    // Mara's entry stays until its time ends.
    expect(await t.db.select().from(waitlistEntries).where(eq(waitlistEntries.userId, await idOf(mara)))).toHaveLength(1);
  });
});

describe('the club', () => {
  it('sees how many wait, not who', async () => {
    const club = await createClub(t);
    await fillAt(club, 18);
    const [ana, vlad] = [await t.register(), await t.register()];
    await join(ana, club, 18);
    await join(vlad, club, 18);
    await join(vlad, club, 17.5, 60);
    const calendar = (await club.send('GET', `/api/club/calendar?date=${day}`)).json();
    expect(calendar.waiting).toEqual([
      { start: h(17.5), duration: 60, count: 1 },
      { start: h(18), duration: 90, count: 2 },
    ]);
    expect(JSON.stringify(calendar.waiting)).not.toContain(ana.email);
    // Once they are told they are not unmet demand any more.
    const { ids, players } = await fillAt(club, 20);
    await join(ana, club, 20);
    expect((await club.send('GET', `/api/club/calendar?date=${day}`)).json().waiting.at(-1)).toMatchObject({ start: h(20), count: 1 });
    await players[0]!.send('POST', `/api/bookings/${ids[0]}/cancel`);
    await t.app.waitlist.tick();
    expect((await club.send('GET', `/api/club/calendar?date=${day}`)).json().waiting.some((item: { start: number }) => item.start === h(20))).toBe(false);
  });
});

describe('personal data', () => {
  it('is in the download, and gone when the account is deleted', async () => {
    const club = await createClub(t);
    await fillAt(club, 18);
    const ana = await t.register();
    const anaId = await idOf(ana);
    await join(ana, club, 18);
    await ana.send('POST', '/api/me/export', { password: PASSWORD });
    const files = unzip((await ana.send('GET', '/api/me/export')).rawPayload);
    const social = JSON.parse(files.get('social.json')!.toString());
    expect(social.waitingFor).toEqual([expect.objectContaining({ clubName: club.name, date: day, time: '18:00', durationMinutes: 90 })]);
    expect([...files.values()].some((file) => file.toString().includes('waitingFor'))).toBe(true);

    const { version } = (await ana.send('GET', '/api/me/deletion')).json();
    expect((await ana.send('POST', '/api/me/deletion', { password: PASSWORD, version, deleteMessages: false })).statusCode).toBe(204);
    await t.app.background.idle();
    expect(await t.db.select().from(waitlistEntries).where(eq(waitlistEntries.userId, anaId))).toEqual([]);
  });
});

/** One online booking that is still waiting for its payment, on one court. */
async function fillCourt(courtId: string) {
  const player = await t.register();
  const response = await player.send('POST', '/api/bookings', at(courtId, 18));
  expect(response.statusCode).toBe(201);
}
