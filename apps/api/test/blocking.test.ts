import type { Match } from '@bookpadel/shared';
import { eq } from 'drizzle-orm';
import { io, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { blocks, bookings, users } from '../src/db/schema.ts';
import { at, createClub } from './club-helpers.ts';
import { downloadData, matchesInData } from './export-helpers.ts';
import { createTestApp, PASSWORD, type TestApp } from './helpers.ts';

let t: TestApp;
let url: string;
const sockets: Socket[] = [];
beforeAll(async () => {
  t = await createTestApp();
  url = await t.app.listen({ port: 0, host: '127.0.0.1' });
});
afterAll(async () => {
  for (const socket of sockets) socket.disconnect();
  await t.close();
});

let counter = 0;
/** Letters only, as names are, and nobody else's. */
const newName = () => `Zv${[...String(++counter).padStart(4, '0')].map((digit) => 'bcdfghjklm'[Number(digit)]).join('')}`;

type Player = Awaited<ReturnType<typeof newPlayer>>;
async function newPlayer(firstName = newName(), lastName = 'Test') {
  const player = await t.register({ firstName, lastName });
  return { ...player, firstName, id: (await player.user()).id as string };
}
const code = (response: { json(): { error: { code: string } } }) => response.json().error.code;
const block = (who: Player, whom: Player) => who.send('PUT', `/api/players/${whom.id}/block`);
const suspend = (who: Player) => t.db.update(users).set({ status: 'suspended' }).where(eq(users.id, who.id));
const write = (from: Player, to: Player) => from.send('POST', `/api/conversations/with/${to.id}`, { body: 'Salut' });
const invite = (organiser: Player, match: Match, ...players: Player[]) =>
  organiser.send('POST', `/api/matches/${match.id}/invites`, { userIds: players.map((player) => player.id) });
const respond = (player: Player, match: Match, accept = true) =>
  player.send('POST', `/api/matches/${match.id}/respond`, { accept });
async function befriend(a: Player, b: Player) {
  await a.send('PUT', `/api/players/${b.id}/friend`);
  await b.send('PUT', `/api/players/${a.id}/friend`);
}
async function askFirst(organiser: Player, match: Match, player: Player) {
  const settings = { visibility: 'open', joinMode: 'request', levelMin: null, levelMax: null };
  await organiser.send('PUT', `/api/matches/${match.id}/settings`, settings);
  await player.send('POST', `/api/matches/${match.id}/join`);
}

/** What reaches this person's browser. */
async function listen(player: Player) {
  const login = await t.client().send('POST', '/api/auth/login', { email: player.email, password: PASSWORD });
  const cookie = String(login.headers['set-cookie']).split(';')[0]!;
  const socket = io(url, { path: '/api/live', transports: ['websocket'], reconnection: false, extraHeaders: { cookie } });
  sockets.push(socket);
  await new Promise<void>((resolve, reject) => {
    socket.on('connect', resolve);
    socket.on('connect_error', reject);
  });
  const events: unknown[] = [];
  socket.onAny((...args) => events.push(args));
  return events;
}
async function settle() {
  await t.app.background.idle();
  await new Promise((resolve) => setTimeout(resolve, 80));
}

/** The same, whoever's ids, names and moments they are. */
const plain = (value: unknown, names: Record<string, string>) =>
  Object.entries(names)
    .reduce((text, [real, shown]) => text.replaceAll(real, shown), JSON.stringify(value))
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>')
    .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/g, '<time>');

// ---- For the one who was blocked

interface World {
  me: Player;
  other: Player;
  club: Awaited<ReturnType<typeof createClub>>;
  match?: Match;
}

const HISTORIES: Record<string, (world: World) => Promise<unknown>> = {
  'strangers': async () => {},
  'friends': ({ me, other }) => befriend(me, other),
  'a friend request from me': ({ me, other }) => me.send('PUT', `/api/players/${other.id}/friend`),
  'a friend request from them': ({ me, other }) => other.send('PUT', `/api/players/${me.id}/friend`),
  'a first message from me': ({ me, other }) => write(me, other),
  'a first message from them': ({ me, other }) => write(other, me),
  'a conversation': async ({ me, other }) => {
    await write(me, other);
    await write(other, me);
  },
  'a message they turned down': async ({ me, other }) => {
    const { conversationId } = (await write(me, other)).json().message;
    await other.send('POST', `/api/conversations/${conversationId}/request`, { accept: false });
  },
  'a message I turned down': async ({ me, other }) => {
    const { conversationId } = (await write(other, me)).json().message;
    await me.send('POST', `/api/conversations/${conversationId}/request`, { accept: false });
  },
  'a match of mine with them in it': async (world) => {
    const { me, other, club } = world;
    const match: Match = (await me.send('POST', '/api/bookings', at(club.courtId, 18))).json().booking;
    world.match = match;
    await invite(me, match, other);
    await respond(other, match);
    await write(other, me);
  },
  'a match of theirs with me in it': async (world) => {
    const { me, other, club } = world;
    const match: Match = (await other.send('POST', '/api/bookings', at(club.courtId, 18))).json().booking;
    world.match = match;
    await invite(other, match, me);
    await respond(me, match);
  },
  'an invitation from me': async (world) => {
    const { me, other, club } = world;
    const match: Match = (await me.send('POST', '/api/bookings', at(club.courtId, 18))).json().booking;
    world.match = match;
    await invite(me, match, other);
  },
  'their request to join mine': async (world) => {
    const { me, other, club } = world;
    const match: Match = (await me.send('POST', '/api/bookings', at(club.courtId, 18))).json().booking;
    world.match = match;
    await askFirst(me, match, other);
  },
};

/** Everything that person can try, and what came back or reached them by itself. */
async function livedThrough(history: string, how: 'blocked me' | 'was suspended') {
  const me = await newPlayer('Eu');
  const other = await newPlayer();
  await other.send('PATCH', '/api/me', { level: 4.5, preferredSide: 'left' });
  await t.db.update(users).set({ avatarFile: 'photo.webp' }).where(eq(users.id, other.id));
  const world: World = { me, other, club: await createClub(t) };
  await HISTORIES[history]!(world);
  await settle();
  const conversations: { id: string }[] = (await me.send('GET', '/api/conversations')).json().conversations;
  const entry = world.match
    ? (await me.send('GET', `/api/bookings/${world.match.id}`)).json().booking.players.find(
        (item: { player: { id: string } | null }) => item.player?.id === other.id,
      )
    : undefined;
  const events = await listen(me);
  const mailsBefore = t.mails.length;

  if (how === 'blocked me') expect((await block(other, me)).statusCode).toBe(204);
  else await suspend(other);
  await settle();

  const answers: unknown[] = [['reached me at once', [...events]]];
  async function attempt(label: string, ...args: Parameters<Player['send']>) {
    const response = await me.send(...args);
    answers.push([label, response.statusCode, response.body ? response.json() : null]);
  }
  async function look() {
    await attempt('profile', 'GET', `/api/players/${other.id}`);
    await attempt('search', 'GET', `/api/players?q=${other.firstName}`);
    await attempt('friends', 'GET', '/api/players/friends');
    await attempt('contact', 'GET', `/api/conversations/with/${other.id}`);
    await attempt('conversations', 'GET', '/api/conversations');
    for (const { id } of conversations) {
      await attempt('conversation', 'GET', `/api/conversations/${id}`);
      await attempt('messages', 'GET', `/api/conversations/${id}/messages`);
    }
    await attempt('inbox', 'GET', '/api/inbox');
    await attempt('notifications', 'GET', '/api/inbox/notifications');
    for (const scope of ['upcoming', 'pending', 'past']) await attempt(scope, 'GET', `/api/bookings?scope=${scope}`);
    if (world.match) await attempt('match', 'GET', `/api/bookings/${world.match.id}`);
    answers.push(['download', await downloadData(me)]);
  }

  await look();
  await attempt('write first', 'POST', `/api/conversations/with/${other.id}`, { body: 'Ești?' });
  for (const { id } of conversations) {
    await attempt('write', 'POST', `/api/conversations/${id}/messages`, { body: 'Alo?' });
    await attempt('accept message', 'POST', `/api/conversations/${id}/request`, { accept: true });
    await attempt('refuse message', 'POST', `/api/conversations/${id}/request`, { accept: false });
  }
  await attempt('befriend', 'PUT', `/api/players/${other.id}/friend`);
  await attempt('block back', 'PUT', `/api/players/${other.id}/block`);
  await attempt('report', 'POST', `/api/players/${other.id}/report`, { reason: 'abuse', details: 'x' });
  if (world.match) {
    const matchUrl = `/api/matches/${world.match.id}`;
    await attempt('invite', 'POST', `${matchUrl}/invites`, { userIds: [other.id] });
    if (entry) await attempt('let in', 'POST', `${matchUrl}/players/${entry.id}/accept`);
    await attempt('book again', 'POST', '/api/bookings', at(world.club.courtId, 20, { inviteFrom: world.match.id }));
    await look();
    if (entry) await attempt('take out', 'DELETE', `${matchUrl}/players/${entry.id}`);
    await attempt('cancel', 'POST', `/api/bookings/${world.match.id}/cancel`);
  }
  await attempt('unfriend', 'DELETE', `/api/players/${other.id}/friend`);
  await attempt('unblock', 'DELETE', `/api/players/${other.id}/block`);
  await look();
  await settle();

  const mails = t.mails.slice(mailsBefore).filter((mail) => mail.to === me.email).map((mail) => mail.subject);
  const names = { [me.email]: '<me>', [other.firstName]: '<other>', [world.club.name]: '<club>' };
  return [...answers, ['reached me', events], ['emails', mails]].map((answer) => plain(answer, names));
}

describe('who blocked me', () => {
  it.each(Object.keys(HISTORIES))('is exactly like someone suspended, after %s', async (history) => {
    expect(await livedThrough(history, 'blocked me')).toEqual(await livedThrough(history, 'was suspended'));
  });

  it('can be blocked back, which changes nothing I see, and keeps them away once they unblock', async () => {
    const [me, other] = [await newPlayer(), await newPlayer()];
    await befriend(me, other);
    expect((await block(other, me)).statusCode).toBe(204);
    expect((await block(me, other)).statusCode).toBe(204);
    // Still exactly like someone suspended, whom I could block too.
    expect((await me.send('GET', `/api/players/${other.id}`)).statusCode).toBe(404);
    expect((await me.send('GET', '/api/players/friends')).json().blocked).toEqual([]);

    expect((await other.send('DELETE', `/api/players/${me.id}/block`)).statusCode).toBe(204);
    // Now my own block is what keeps us apart, and I can see it.
    expect((await me.send('GET', `/api/players/${other.id}`)).json().player).toMatchObject({ id: other.id, isBlocked: true });
    expect((await me.send('GET', '/api/players/friends')).json().blocked).toMatchObject([{ id: other.id }]);
    expect((await other.send('GET', `/api/players/${me.id}`)).statusCode).toBe(404);
    expect((await write(other, me)).statusCode).toBe(404);
    expect((await other.send('PUT', `/api/players/${me.id}/friend`)).statusCode).toBe(404);
  });

  it('can only be about a player who exists, and not about myself', async () => {
    const [me, admin] = [await newPlayer(), await newPlayer()];
    await t.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.id));
    for (const id of [me.id, admin.id, '01a00000-0000-7000-8000-000000000000']) {
      expect((await me.send('PUT', `/api/players/${id}/block`)).statusCode).toBe(404);
      expect((await me.send('POST', `/api/players/${id}/report`, { reason: 'abuse', details: '' })).statusCode).toBe(404);
    }
  });

  it('does not change who else a search finds', async () => {
    const me = await newPlayer();
    const lastName = newName();
    let last!: Player;
    // One more than a page, with a friend at the end.
    for (const letter of 'abcdefghijklmnopqrstu') last = await newPlayer(`Cautat${letter}`, lastName);
    await befriend(me, last);
    const found = async () => (await me.send('GET', `/api/players?q=${lastName}`)).json().players;
    const before = await found();
    await block(await newPlayer(), me);
    expect(await found()).toEqual(before);
  });

  it('gets the same answer as someone suspended when a match has too many invitations', async () => {
    const answers = [];
    for (const how of ['blocked', 'suspended']) {
      const [organiser, inside, outside] = [await newPlayer(), await newPlayer(), await newPlayer()];
      const club = await createClub(t);
      const match: Match = (await organiser.send('POST', '/api/bookings', at(club.courtId, 18))).json().booking;
      await invite(organiser, match, inside);
      await respond(inside, match);
      for (let i = 0; i < 10; i++) await invite(organiser, match, await newPlayer());
      if (how === 'blocked') await block(inside, outside);
      else await suspend(outside);
      answers.push((await invite(organiser, match, outside)).body);
    }
    expect(answers[0]).toBe(answers[1]);
  });
});

// ---- A match that is hidden by a block

const ENDINGS = {
  'it is cancelled': ({ organiser, match }: Hidden) => organiser.send('POST', `/api/bookings/${match.id}/cancel`),
  'the club cancels it': ({ club, match }: Hidden) =>
    club.send('POST', `/api/club/calendar/${match.id}/cancel`, { reason: 'Ploaie' }),
  'the organiser takes it back': ({ organiser, match, entryId }: Hidden) =>
    organiser.send('DELETE', `/api/matches/${match.id}/players/${entryId}`),
  'it starts': ({ match }: Hidden) =>
    t.db.update(bookings).set({ startsAt: new Date(Date.now() - 60_000) }).where(eq(bookings.id, match.id)),
};
interface Hidden {
  organiser: Player;
  club: World['club'];
  match: Match;
  entryId: string;
}

async function afterHiding(asked: 'invited' | 'requested', how: 'block' | 'organiser', ending: keyof typeof ENDINGS) {
  const [organiser, inside, me] = [await newPlayer('Org'), await newPlayer('Inside'), await newPlayer('Eu')];
  const club = await createClub(t);
  const match: Match = (await organiser.send('POST', '/api/bookings', at(club.courtId, 18))).json().booking;
  await invite(organiser, match, inside);
  await respond(inside, match);
  if (asked === 'invited') await invite(organiser, match, me);
  else await askFirst(organiser, match, me);
  const { players } = (await organiser.send('GET', `/api/bookings/${match.id}`)).json().booking;
  const entryId = players.find((item: { player: { id: string } }) => item.player.id === me.id).id as string;
  if (how === 'block') await block(inside, me);
  else await organiser.send('DELETE', `/api/matches/${match.id}/players/${entryId}`);
  await settle();
  const events = await listen(me);
  const mailsBefore = t.mails.length;

  const answers: unknown[] = [];
  async function tryAll() {
    for (const [method, path, body] of [
      ['GET', `/api/bookings/${match.id}`],
      ['GET', '/api/bookings?scope=pending'],
      ['POST', `/api/matches/${match.id}/respond`, { accept: false }],
      ['POST', `/api/matches/${match.id}/respond`, { accept: true }],
      ['POST', `/api/matches/${match.id}/leave`],
    ] as const) {
      const response = await me.send(method, path, body);
      answers.push([method, path, response.statusCode, response.body]);
    }
  }
  await tryAll();
  answers.push(await matchesInData(me));
  await organiser.send('POST', `/api/matches/${match.id}/guests`, { name: 'Gigi' });
  await ENDINGS[ending]({ organiser, club, match, entryId });
  await tryAll();
  answers.push(await matchesInData(me));
  await settle();
  const mails = t.mails.slice(mailsBefore).filter((mail) => mail.to === me.email).map((mail) => mail.subject);
  return plain([answers, events, mails], { [club.name]: '<club>' });
}

describe.each(['invited', 'requested'] as const)('a match that a block hides from someone %s', (asked) => {
  it.each(Object.keys(ENDINGS) as (keyof typeof ENDINGS)[])('is exactly like one they were taken out of, also when %s', async (ending) => {
    expect(await afterHiding(asked, 'block', ending)).toBe(await afterHiding(asked, 'organiser', ending));
  });
});

// ---- For the one who blocked

describe('who I blocked', () => {
  it('still exists for me, also when they blocked me too', async () => {
    for (const both of [false, true]) {
      const [me, other] = [await newPlayer(), await newPlayer()];
      await block(me, other);
      // Written directly, so that both blocks are there.
      if (both) await t.db.insert(blocks).values({ blockerId: other.id, blockedId: me.id });
      const profile = await me.send('GET', `/api/players/${other.id}`);
      expect(profile.json().player).toMatchObject({ id: other.id, isBlocked: true });
      expect((await me.send('GET', '/api/players/friends')).json().blocked).toMatchObject([{ id: other.id }]);
      expect((await me.send('GET', `/api/conversations/with/${other.id}`)).json().mode).toBe('blocked');
      expect(code(await me.send('PUT', `/api/players/${other.id}/friend`))).toBe('cannot_contact');
      expect(code(await write(me, other))).toBe('cannot_contact');
      expect((await block(me, other)).statusCode).toBe(204);
    }
  });

  it('keeps their name and photo in our conversation', async () => {
    const [me, other] = [await newPlayer(), await newPlayer()];
    await t.db.update(users).set({ avatarFile: 'photo.webp' }).where(eq(users.id, other.id));
    await write(me, other);
    await block(me, other);
    expect((await me.send('GET', '/api/conversations')).json().conversations).toMatchObject([
      { isBlocked: true, other: { firstName: other.firstName, avatarUrl: expect.stringContaining('photo.webp') } },
    ]);
  });

  it('cannot have a message of theirs accepted, which would tell them', async () => {
    const [me, other] = [await newPlayer(), await newPlayer()];
    const { conversationId } = (await write(other, me)).json().message;
    const events = await listen(other);
    await block(me, other);
    expect(code(await me.send('POST', `/api/conversations/${conversationId}/request`, { accept: true }))).toBe('cannot_contact');
    expect((await me.send('POST', `/api/conversations/${conversationId}/request`, { accept: false })).statusCode).toBe(204);
    await settle();
    expect(events).toEqual([]);
  });

  it('can no longer use my invitation, and cannot tell me about theirs', async () => {
    const [me, other] = [await newPlayer(), await newPlayer()];
    const club = await createClub(t);
    const mine: Match = (await me.send('POST', '/api/bookings', at(club.courtId, 18))).json().booking;
    const theirs: Match = (await other.send('POST', '/api/bookings', at(club.smallCourtId, 18))).json().booking;
    await invite(me, mine, other);
    await askFirst(other, theirs, me);
    await settle();
    await block(me, other);
    expect((await me.send('GET', `/api/bookings/${mine.id}`)).json().booking.players).toHaveLength(1);
    const events = await listen(me);
    const entry = (await other.send('GET', `/api/bookings/${theirs.id}`)).json().booking.players.find(
      (item: { player: { id: string } }) => item.player.id === me.id,
    );
    await other.send('DELETE', `/api/matches/${theirs.id}/players/${entry.id}`);
    await settle();
    expect(events).toEqual([]);
  });

  it('changes my other open pages at once', async () => {
    const [me, other] = [await newPlayer(), await newPlayer()];
    const events = await listen(me);
    await block(me, other);
    await settle();
    expect(events).toEqual([['friends']]);
  });
});

describe('reports', () => {
  it('reach admins about someone suspended too, and only about players', async () => {
    const [me, other, admin] = [await newPlayer(), await newPlayer(), await newPlayer()];
    await t.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.id));
    await suspend(other);
    const report = (id: string) => me.send('POST', `/api/players/${id}/report`, { reason: 'abuse', details: '' });
    expect((await report(other.id)).statusCode).toBe(204);
    const { reports } = (await admin.send('GET', '/api/admin/reports')).json();
    expect(reports).toContainEqual(expect.objectContaining({ reported: expect.objectContaining({ id: other.id, isSuspended: true }) }));
    const club = await createClub(t);
    for (const id of [me.id, club.clubId, (await club.user()).id]) expect((await report(id)).statusCode).toBe(404);
  });
});
