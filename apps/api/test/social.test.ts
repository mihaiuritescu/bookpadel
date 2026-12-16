import { eq } from 'drizzle-orm';
import { io, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { users } from '../src/db/schema.ts';
import { at, createClub } from './club-helpers.ts';
import { createTestApp, PASSWORD, type TestApp } from './helpers.ts';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

type Player = Awaited<ReturnType<typeof newPlayer>>;
async function newPlayer(firstName: string, lastName = 'Test') {
  const player = await t.register({ firstName, lastName });
  return { ...player, id: (await player.user()).id as string };
}
async function befriend(a: Player, b: Player) {
  await a.send('PUT', `/api/players/${b.id}/friend`);
  await b.send('PUT', `/api/players/${a.id}/friend`);
}
const code = (response: { json(): { error: { code: string } } }) => response.json().error.code;

describe('finding players', () => {
  const search = async (player: Player, q: string) =>
    (await player.send('GET', `/api/players?q=${encodeURIComponent(q)}`)).json().players;

  it('works by name, without diacritics, and shows nothing private', async () => {
    const [ana, target] = [await newPlayer('Ana'), await newPlayer('Ștefănel', 'Țurcan-Pop')];
    for (const q of ['stefanel', 'turcan', 'pop stefane']) expect(await search(ana, q)).toHaveLength(1);
    const response = await ana.send('GET', '/api/players?q=stefanel');
    expect(Object.keys(response.json().players[0]).sort()).toEqual(['avatarUrl', 'firstName', 'id', 'lastName', 'level', 'preferredSide', 'relation']);
    expect(await search(ana, target.email)).toEqual([]);
    expect(await search(ana, '%%')).toEqual([]);
    expect((await ana.send('GET', '/api/players?q=a')).statusCode).toBe(400);
    expect((await t.client().send('GET', '/api/players?q=stefanel')).statusCode).toBe(401);
    expect((await search(target, 'stefanel'))).toEqual([]);
  });

  it('respects hiding, except for friends, and leaves out clubs and suspended people', async () => {
    const [ana, hidden] = [await newPlayer('Ana'), await newPlayer('Ascunsulica')];
    await hidden.send('PATCH', '/api/me', { isSearchable: false });
    expect(await search(ana, 'ascunsulica')).toEqual([]);
    await befriend(hidden, ana);
    expect(await search(ana, 'ascunsulica')).toMatchObject([{ relation: 'friend' }]);
    await t.db.update(users).set({ status: 'suspended' }).where(eq(users.id, hidden.id));
    expect(await search(ana, 'ascunsulica')).toEqual([]);
    expect((await ana.send('GET', `/api/players/${hidden.id}`)).statusCode).toBe(404);
    await t.register({ accountType: 'club', firstName: 'Patronescu' });
    expect(await search(ana, 'patronescu')).toEqual([]);
  });
});

describe('friends', () => {
  const lists = async (player: Player) => {
    const { friends, received, sent } = (await player.send('GET', '/api/players/friends')).json();
    return [friends, received, sent].map((list) => list.map((p: { firstName: string }) => p.firstName));
  };

  it('need both sides', async () => {
    const [ana, vlad] = [await newPlayer('Ana'), await newPlayer('Vlad')];
    await ana.send('PUT', `/api/players/${vlad.id}/friend`);
    await ana.send('PUT', `/api/players/${vlad.id}/friend`);
    expect(await lists(ana)).toEqual([[], [], ['Vlad']]);
    expect(await lists(vlad)).toEqual([[], ['Ana'], []]);
    await vlad.send('PUT', `/api/players/${ana.id}/friend`);
    expect(await lists(ana)).toEqual([['Vlad'], [], []]);
    await t.app.background.idle();
    const types = (await ana.send('GET', '/api/inbox/notifications')).json().notifications.map((n: { type: string }) => n.type);
    expect(types).toEqual(['friend_accepted']);
    await ana.send('DELETE', `/api/players/${vlad.id}/friend`);
    expect(await lists(vlad)).toEqual([[], [], []]);
  });

  it('are made when both ask at the same moment', async () => {
    const [ana, vlad] = [await newPlayer('Ana'), await newPlayer('Vlad')];
    await Promise.all([ana.send('PUT', `/api/players/${vlad.id}/friend`), vlad.send('PUT', `/api/players/${ana.id}/friend`)]);
    expect(await lists(ana)).toEqual([['Vlad'], [], []]);
  });
});

describe('messages', () => {
  const write = (from: Player, to: Player, body = 'Salut!') => from.send('POST', `/api/conversations/with/${to.id}`, { body });
  const inbox = async (player: Player) => (await player.send('GET', '/api/conversations')).json().conversations;

  it('from a stranger are one request until it is answered', async () => {
    const [ana, vlad] = [await newPlayer('Ana'), await newPlayer('Vlad')];
    const { conversationId: id } = (await write(ana, vlad)).json().message;
    expect(code(await write(ana, vlad, 'Hei?'))).toBe('request_pending');
    expect(code(await ana.send('POST', `/api/conversations/${id}/messages`, { body: 'Hei?' }))).toBe('request_pending');
    expect(await inbox(vlad)).toMatchObject([{ request: 'received', unread: 1, other: { firstName: 'Ana' } }]);
    expect(await inbox(ana)).toMatchObject([{ request: 'sent', unread: 0 }]);
    expect((await ana.send('POST', `/api/conversations/${id}/request`, { accept: true })).statusCode).toBe(404);
    await vlad.send('POST', `/api/conversations/${id}/request`, { accept: true });
    expect((await ana.send('POST', `/api/conversations/${id}/messages`, { body: 'Mersi!' })).statusCode).toBe(201);
    expect(await inbox(ana)).toMatchObject([{ request: null }]);
  });

  it('that are turned down stay quiet, and the sender is not told', async () => {
    const [ana, vlad] = [await newPlayer('Ana'), await newPlayer('Vlad')];
    const { conversationId: id } = (await write(ana, vlad)).json().message;
    const before = (await inbox(ana))[0];
    await vlad.send('POST', `/api/conversations/${id}/request`, { accept: false });
    expect(await inbox(vlad)).toEqual([]);
    expect((await vlad.send('GET', '/api/inbox')).json().messages).toBe(0);
    expect((await inbox(ana))[0]).toEqual(before);
    expect(code(await write(ana, vlad, 'Hei?'))).toBe('request_pending');
    expect((await write(vlad, ana, 'M-am răzgândit')).statusCode).toBe(201);
    expect((await write(ana, vlad, 'Super')).statusCode).toBe(201);
  });

  it('are free between friends and people who share a match', async () => {
    const [ana, vlad, ioana] = [await newPlayer('Ana'), await newPlayer('Vlad'), await newPlayer('Ioana')];
    await befriend(ana, vlad);
    for (const body of ['1', '2']) expect((await write(ana, vlad, body)).statusCode).toBe(201);
    const contact = async () => (await ana.send('GET', `/api/conversations/with/${ioana.id}`)).json().mode;
    expect(await contact()).toBe('request');
    const club = await createClub(t);
    const { booking } = (await ana.send('POST', '/api/bookings', at(club.courtId, 18))).json();
    await ana.send('POST', `/api/matches/${booking.id}/invites`, { userIds: [ioana.id] });
    expect(await contact()).toBe('request');
    await ioana.send('POST', `/api/matches/${booking.id}/respond`, { accept: true });
    expect(await contact()).toBe('open');
  });

  it('make one conversation even when both write first at once', async () => {
    const [ana, vlad] = [await newPlayer('Ana'), await newPlayer('Vlad')];
    await befriend(ana, vlad);
    const [a, b] = await Promise.all([write(ana, vlad), write(vlad, ana)]);
    expect(a.json().message.conversationId).toBe(b.json().message.conversationId);
    expect((await inbox(ana))).toHaveLength(1);
  });

  it('cannot be read or written by anyone else', async () => {
    const [ana, vlad, spy] = [await newPlayer('Ana'), await newPlayer('Vlad'), await newPlayer('Spion')];
    await befriend(ana, vlad);
    const { id, conversationId } = (await write(ana, vlad, 'secret')).json().message;
    const base = `/api/conversations/${conversationId}`;
    expect((await spy.send('GET', base)).statusCode).toBe(404);
    expect((await spy.send('GET', `${base}/messages`)).statusCode).toBe(404);
    expect((await spy.send('POST', `${base}/messages`, { body: 'x' })).statusCode).toBe(404);
    expect((await spy.send('POST', `${base}/read`, { messageId: id })).statusCode).toBe(404);
    expect((await spy.send('POST', `${base}/request`, { accept: true })).statusCode).toBe(404);
  });

  it('count as unread until read, page backwards and reject bad text', async () => {
    const [ana, vlad] = [await newPlayer('Ana'), await newPlayer('Vlad')];
    await befriend(ana, vlad);
    const { conversationId } = (await write(ana, vlad, 'nr 1')).json().message;
    const base = `/api/conversations/${conversationId}`;
    for (let i = 2; i <= 45; i++) await ana.send('POST', `${base}/messages`, { body: `nr ${i}` });
    const unread = async () => [(await inbox(vlad))[0].unread, (await vlad.send('GET', '/api/inbox')).json().messages];
    expect(await unread()).toEqual([45, 1]);
    const latest = (await vlad.send('GET', `${base}/messages`)).json();
    expect([latest.messages.length, latest.messages[0].body, latest.messages.at(-1).body, latest.hasMore]).toEqual([40, 'nr 6', 'nr 45', true]);
    const older = (await vlad.send('GET', `${base}/messages?before=${latest.messages[0].id}`)).json();
    expect([older.messages.map((m: { body: string }) => m.body), older.hasMore]).toEqual([['nr 1', 'nr 2', 'nr 3', 'nr 4', 'nr 5'], false]);
    await vlad.send('POST', `${base}/read`, { messageId: latest.messages.at(-1).id });
    await vlad.send('POST', `${base}/read`, { messageId: latest.messages[0].id });
    expect(await unread()).toEqual([0, 0]);
    expect((await ana.send('POST', `${base}/messages`, { body: '   ' })).statusCode).toBe(400);
    expect((await ana.send('POST', `${base}/messages`, { body: 'x'.repeat(2001) })).statusCode).toBe(400);
  });
});

describe('blocking and reporting', () => {
  it('cuts every contact, both ways, until it is undone', async () => {
    const [ana, vlad] = [await newPlayer('Ana'), await newPlayer('Enervantescu')];
    await befriend(ana, vlad);
    const { conversationId } = (await ana.send('POST', `/api/conversations/with/${vlad.id}`, { body: 'Salut' })).json().message;
    const club = await createClub(t);
    const { booking } = (await vlad.send('POST', '/api/bookings', at(club.courtId, 18))).json();
    await vlad.send('POST', `/api/matches/${booking.id}/invites`, { userIds: [ana.id] });

    await ana.send('PUT', `/api/players/${vlad.id}/block`);
    expect((await ana.send('GET', '/api/players/friends')).json()).toMatchObject({ friends: [], blocked: [{ id: vlad.id }] });
    expect((await ana.send('GET', '/api/bookings?scope=pending')).json().bookings).toEqual([]);
    expect((await ana.send('GET', '/api/players?q=enervantescu')).json().players).toEqual([]);
    expect((await vlad.send('GET', `/api/players/${ana.id}`)).statusCode).toBe(404);
    for (const player of [ana, vlad]) {
      expect(code(await player.send('POST', `/api/conversations/${conversationId}/messages`, { body: 'x' }))).toBe('cannot_contact');
    }
    expect(code(await vlad.send('PUT', `/api/players/${ana.id}/friend`))).toBe('not_found');
    expect(code(await ana.send('PUT', `/api/players/${vlad.id}/friend`))).toBe('cannot_contact');
    expect(code(await vlad.send('POST', `/api/matches/${booking.id}/invites`, { userIds: [ana.id] }))).toBe('player_unavailable');
    // The person who was blocked cannot undo it.
    await vlad.send('DELETE', `/api/players/${ana.id}/block`);
    expect((await vlad.send('GET', `/api/players/${ana.id}`)).statusCode).toBe(404);
    expect((await ana.send('GET', `/api/players/${vlad.id}`)).json().player.isBlocked).toBe(true);
    await ana.send('DELETE', `/api/players/${vlad.id}/block`);
    expect((await vlad.send('GET', `/api/players/${ana.id}`)).statusCode).toBe(200);
  });

  it('gives admins the messages as evidence and lets them suspend', async () => {
    const [ana, bully, admin] = [await newPlayer('Ana'), await newPlayer('Rău'), await newPlayer('Admin')];
    await t.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.id));
    await bully.send('POST', `/api/conversations/with/${ana.id}`, { body: 'ceva urât' });
    expect((await ana.send('POST', `/api/players/${bully.id}/report`, { details: '' })).statusCode).toBe(400);
    expect((await ana.send('POST', `/api/players/${bully.id}/report`, { reason: 'abuse', details: '' })).statusCode).toBe(204);
    expect((await ana.send('GET', '/api/admin/reports')).statusCode).toBe(403);
    const [report] = (await admin.send('GET', '/api/admin/reports')).json().reports;
    expect(report).toMatchObject({
      reason: 'abuse', details: null, reporter: { email: ana.email }, reported: { email: bully.email, isSuspended: false },
      messages: [{ isFromReported: true, body: 'ceva urât' }],
    });
    await admin.send('PUT', `/api/admin/players/${bully.id}/suspended`, { suspended: true });
    expect(await bully.user()).toBeNull();
    expect((await admin.send('PUT', `/api/admin/players/${admin.id}/suspended`, { suspended: true })).statusCode).toBe(404);
    await admin.send('POST', `/api/admin/reports/${report.id}/close`);
    const stillOpen = (await admin.send('GET', '/api/admin/reports')).json().reports.map((item: { id: string }) => item.id);
    expect(stillOpen).not.toContain(report.id);
    await admin.send('PUT', `/api/admin/players/${bully.id}/suspended`, { suspended: false });
    const login = await t.client().send('POST', '/api/auth/login', { email: bully.email, password: PASSWORD });
    expect(login.statusCode).toBe(200);
  });
});

describe('live connection', () => {
  let url: string;
  const open: Socket[] = [];
  beforeAll(async () => {
    url = await t.app.listen({ port: 0, host: '127.0.0.1' });
  });
  afterAll(() => open.forEach((socket) => socket.disconnect()));

  async function connect(email?: string, headers: Record<string, string> = {}) {
    let cookie = '';
    if (email) {
      const login = await t.client().send('POST', '/api/auth/login', { email, password: PASSWORD });
      cookie = String(login.headers['set-cookie']).split(';')[0]!;
    }
    const socket = io(url, { path: '/api/live', transports: ['websocket'], reconnection: false, extraHeaders: { cookie, ...headers } });
    open.push(socket);
    const result = await new Promise<string>((resolve) => {
      socket.on('connect', () => resolve('connected'));
      socket.on('connect_error', () => resolve('refused'));
    });
    const events: unknown[][] = [];
    socket.onAny((...args) => events.push(args));
    return { socket, result, events };
  }
  const settle = async () => {
    await t.app.background.idle();
    await new Promise((resolve) => setTimeout(resolve, 80));
  };

  it('needs a session and the right website', async () => {
    const ana = await newPlayer('Ana');
    expect((await connect()).result).toBe('refused');
    expect((await connect(ana.email, { origin: 'https://evil.example' })).result).toBe('refused');
    expect((await connect(ana.email)).result).toBe('connected');
  });

  it('delivers messages and notifications to the right people only', async () => {
    const [ana, vlad, spy] = [await newPlayer('Ana'), await newPlayer('Vlad'), await newPlayer('Spion')];
    const [anaLive, vladLive, spyLive] = [await connect(ana.email), await connect(vlad.email), await connect(spy.email)];
    await befriend(ana, vlad);
    await ana.send('POST', `/api/conversations/with/${vlad.id}`, { body: 'Pe viu' });
    await settle();
    const bodies = (live: { events: unknown[][] }) =>
      live.events.filter(([name]) => name === 'message').map(([, message]) => (message as { body: string }).body);
    expect([bodies(anaLive), bodies(vladLive), bodies(spyLive)]).toEqual([['Pe viu'], ['Pe viu'], []]);
    expect(vladLive.events.filter(([name]) => name === 'notification')).toMatchObject([['notification', { type: 'friend_request', actor: { name: 'Ana Test' } }]]);
    expect(spyLive.events).toEqual([]);
  });

  it('ends with a password change', async () => {
    const ana = await newPlayer('Ana');
    const { socket } = await connect(ana.email);
    const closed = new Promise((resolve) => socket.on('disconnect', () => resolve(true)));
    await ana.send('POST', '/api/auth/change-password', { currentPassword: PASSWORD, newPassword: 'o parola complet noua' });
    expect(await closed).toBe(true);
  });
});
