import { randomBytes } from 'node:crypto';
import { DEFAULT_TIMEZONE, todayIn } from '@bookpadel/shared';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookingPlayers, bookings, closures, conversationMembers, conversations, courts, messages, notifications, users } from '../src/db/schema.ts';
import { zip } from '../src/lib/zip.ts';
import { notice } from '../src/modules/export/notice.ts';
import { at, createClub } from './club-helpers.ts';
import { downloadData, downloadFiles, unzip } from './export-helpers.ts';
import { createTestApp, PASSWORD, uploadForm, type TestApp } from './helpers.ts';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp({ PRIVACY_EMAIL: 'date@bookpadel.example' });
});
afterAll(() => t.close());

let counter = 0;
const letters = () => [...String(++counter).padStart(3, '0')].map((digit) => 'bcdfghjklm'[Number(digit)]).join('');

type Player = Awaited<ReturnType<typeof newPlayer>>;
async function newPlayer(firstName = `Xq${letters()}`) {
  const player = await t.register({ firstName, lastName: 'Export' });
  return { ...player, name: `${firstName} Export`, id: (await player.user()).id as string };
}
const write = async (from: Player, to: Player, body: string) =>
  (await from.send('POST', `/api/conversations/with/${to.id}`, { body })).json().message;
const prepare = (player: Pick<Player, 'send'>, password = PASSWORD) => player.send('POST', '/api/me/export', { password });

async function photo() {
  return uploadForm(await sharp({ create: { width: 40, height: 40, channels: 3, background: '#336699' } }).png().toBuffer());
}

async function sharedMatch() {
  const [organiser, guest] = [await newPlayer(), await newPlayer()];
  const club = await createClub(t);
  const { id } = (await organiser.send('POST', '/api/bookings', at(club.courtId, 18))).json().booking;
  await organiser.send('POST', `/api/matches/${id}/invites`, { userIds: [guest.id] });
  await guest.send('POST', `/api/matches/${id}/respond`, { accept: true });
  await t.app.background.idle();
  const [room] = await t.db.select().from(conversations).where(eq(conversations.bookingId, id));
  return { organiser, guest, club, id: id as string, roomId: room!.id };
}

describe('the download', () => {
  it('needs the account’s password', async () => {
    const player = await newPlayer();
    expect((await player.send('GET', '/api/me/export')).statusCode).toBe(403);
    const wrong = await prepare(player, 'not the password');
    expect(wrong.json().error.code).toBe('wrong_password');
    expect((await player.send('GET', '/api/me/export')).statusCode).toBe(403);
    expect((await prepare(player)).statusCode).toBe(204);
    const response = await player.send('GET', '/api/me/export');
    expect(response.statusCode).toBe(200);
    expect(response.headers).toMatchObject({
      'content-type': 'application/zip',
      'cache-control': 'private, no-store',
      'content-disposition': `attachment; filename="bookpadel-${todayIn(DEFAULT_TIMEZONE)}.zip"`,
    });
    // Some phones ask twice.
    expect((await player.send('GET', '/api/me/export')).statusCode).toBe(200);
  });

  it('needs someone who is logged in', async () => {
    const visitor = t.client();
    expect((await prepare(visitor as never)).statusCode).toBe(401);
    expect((await visitor.send('GET', '/api/me/export')).statusCode).toBe(401);
  });

  it('gives its cookie only to the download, and not to other websites', async () => {
    const player = await newPlayer();
    const cookie = (await prepare(player)).cookies.find(({ name }) => name === 'bp_export');
    expect(cookie).toMatchObject({ path: '/api/me/export', httpOnly: true, sameSite: 'Strict', maxAge: 300 });
    const refused = await player.send('POST', '/api/me/export', { password: PASSWORD }, { origin: 'https://elsewhere.example', host: 'localhost' });
    expect(refused.statusCode).toBe(403);
  });

  it('cannot be had with someone else’s cookie', async () => {
    const [ana, spy] = [await newPlayer(), await newPlayer()];
    const ticket = (await prepare(ana)).cookies.find(({ name }) => name === 'bp_export')!.value;
    const login = await t.client().send('POST', '/api/auth/login', { email: spy.email, password: PASSWORD });
    const session = login.cookies.find(({ name }) => name === 'bp_session')!.value;
    const stolen = await t.app.inject({ url: '/api/me/export', cookies: { bp_session: session, bp_export: ticket } });
    expect(stolen.statusCode).toBe(403);
  });

  it('ends when the password changes', async () => {
    const player = await newPlayer();
    await prepare(player);
    await player.send('POST', '/api/auth/change-password', { currentPassword: PASSWORD, newPassword: 'another long password' });
    expect((await player.send('GET', '/api/me/export')).statusCode).toBe(403);
  });

  it('is no second way to guess the password', async () => {
    const player = await newPlayer();
    for (let i = 0; i < 5; i++) await prepare(player, 'not the password');
    const change = () => player.send('POST', '/api/auth/change-password', { currentPassword: 'not the password', newPassword: 'another long password' });
    for (let i = 0; i < 5; i++) expect((await change()).statusCode).toBe(400);
    expect((await prepare(player)).statusCode).toBe(429);
  });

  it('is limited to ten an hour', async () => {
    const player = await newPlayer();
    await prepare(player);
    for (let i = 0; i < 10; i++) expect((await player.send('GET', '/api/me/export')).statusCode).toBe(200);
    expect((await player.send('GET', '/api/me/export')).statusCode).toBe(429);
  });
});

describe('a player’s data', () => {
  it('holds the account, profile, billing details and photo', async () => {
    const player = await newPlayer();
    await player.send('PATCH', '/api/me', { level: 4.5, preferredSide: 'left', isSearchable: false });
    await player.send('PUT', '/api/billing/person', { county: 'CJ', city: 'Cluj-Napoca', address: '' });
    const form = await photo();
    expect((await player.send('PUT', '/api/me/avatar', form.payload, form.headers)).statusCode).toBe(200);

    const files = await downloadFiles(player);
    expect([...files.keys()]).toEqual([
      'CITESTE-MA.txt', 'account.json', 'matches.json', 'payments.json', 'messages.json', 'social.json', 'notifications.json', 'photo.webp',
    ]);
    expect(JSON.parse(files.get('account.json')!.toString())).toMatchObject({
      email: player.email,
      role: 'player',
      language: 'ro',
      createdAt: expect.any(String),
      photo: 'photo.webp',
      profile: { level: 4.5, preferredSide: 'left', isSearchable: false },
      billing: { person: { county: 'CJ', city: 'Cluj-Napoca' }, company: null },
    });
    expect((await sharp(files.get('photo.webp')).metadata()).format).toBe('webp');
  });

  it('says what is left out and where to ask for it', async () => {
    const player = await newPlayer();
    const text = (await downloadData(player))['CITESTE-MA.txt'];
    expect(text).toContain('date@bookpadel.example');
    expect(text).toContain('sesizările despre tine');
    await player.send('PATCH', '/api/me', { locale: 'en' });
    expect((await downloadData(player))['README.txt']).toContain('reports about you');
    expect(notice('en', 'player', undefined)).toContain('the BookPadel team');
  });

  it('holds matches with names only, and no link to join', async () => {
    const { organiser, guest, club, id } = await sharedMatch();
    await organiser.send('POST', `/api/matches/${id}/guests`, { name: 'Gigi' });
    await organiser.send('PUT', `/api/matches/${id}/link`, { on: true });
    await t.db.update(bookings).set({ customerId: 'cus_SECRET', cardId: 'pm_SECRET', inviteToken: `token-${id}` }).where(eq(bookings.id, id));

    const data = await downloadData(organiser);
    expect(data['matches.json']).toMatchObject([
      {
        id,
        isOrganiser: true,
        bookedAt: expect.any(String),
        time: '18:00',
        durationMinutes: 90,
        priceBani: 24_000,
        club: { name: club.name },
        players: [{ name: organiser.name }, { name: guest.name, status: 'joined' }, { name: 'Gigi', isGuest: true }],
      },
    ]);
    const text = JSON.stringify(data);
    const [row] = await t.db.select().from(users).where(eq(users.id, organiser.id));
    for (const secret of ['cus_SECRET', 'pm_SECRET', `token-${id}`, row!.passwordHash, guest.email, guest.id, club.email]) {
      expect(text).not.toContain(secret);
    }
  });

  it('holds invitations that are still open, and not those that ended', async () => {
    const [organiser, asked] = [await newPlayer(), await newPlayer()];
    const club = await createClub(t);
    const { id } = (await organiser.send('POST', '/api/bookings', at(club.courtId, 18))).json().booking;
    await organiser.send('POST', `/api/matches/${id}/invites`, { userIds: [asked.id] });
    expect((await downloadData(asked))['matches.json']).toMatchObject([{ id, myStatus: 'invited', bookedAt: null }]);
    await organiser.send('POST', `/api/bookings/${id}/cancel`);
    expect((await downloadData(asked))['matches.json']).toEqual([]);
    expect((await downloadData(organiser))['matches.json']).toMatchObject([{ id, status: 'cancelled' }]);
  });

  it('holds both sides of every chat they are in, all of it', async () => {
    const { organiser, guest, roomId } = await sharedMatch();
    const rows = Array.from({ length: 95 }, (_, i) => ({ conversationId: roomId, senderId: i % 2 ? guest.id : organiser.id, body: `line ${i}` }));
    await t.db.insert(messages).values(rows);
    const [chat] = (await downloadData(guest))['messages.json'].conversations;
    expect(chat).toMatchObject({ type: 'match', with: null, request: null });
    const written = chat.messages.filter((message: { event: string | null }) => !message.event);
    expect(written).toHaveLength(95);
    expect(written).toContainEqual(expect.objectContaining({ from: organiser.name, isMine: false, text: 'line 94' }));
    expect(written).toContainEqual(expect.objectContaining({ from: guest.name, isMine: true, text: 'line 93' }));
    expect(chat.messages).toContainEqual(expect.objectContaining({ event: 'joined', from: guest.name, isMine: false }));
  });

  it.each(['left', 'was removed from'])('holds only their own messages of a chat they %s', async (how) => {
    const { organiser, guest, id, roomId } = await sharedMatch();
    await guest.send('POST', `/api/conversations/${roomId}/messages`, { body: 'mine before' });
    await organiser.send('POST', `/api/conversations/${roomId}/messages`, { body: 'theirs before' });
    if (how === 'left') await guest.send('POST', `/api/matches/${id}/leave`);
    else {
      const { players } = (await organiser.send('GET', `/api/bookings/${id}`)).json().booking;
      const entry = players.find((item: { player: { id: string } }) => item.player.id === guest.id);
      await organiser.send('DELETE', `/api/matches/${id}/players/${entry.id}`);
    }
    await t.app.background.idle();
    await organiser.send('POST', `/api/conversations/${roomId}/messages`, { body: 'theirs after' });

    const data = await downloadData(guest);
    expect(data['messages.json']).toMatchObject({ conversations: [], myMessagesInChatsILeft: [{ text: 'mine before', match: { id } }] });
    expect(data['messages.json'].myMessagesInChatsILeft).toHaveLength(1);
    expect(JSON.stringify(data)).not.toContain('theirs');
    expect(data['matches.json']).toEqual([]);
  });

  it('shows a request that was turned down as sent, and not to who turned it down', async () => {
    const [sender, receiver] = [await newPlayer(), await newPlayer()];
    const { conversationId } = await write(sender, receiver, 'can we play');
    const before = (await downloadData(sender))['messages.json'];
    expect(before.conversations).toMatchObject([{ with: receiver.name, request: 'sent', messages: [{ text: 'can we play' }] }]);
    expect((await downloadData(receiver))['messages.json'].conversations).toMatchObject([{ request: 'received' }]);

    await receiver.send('POST', `/api/conversations/${conversationId}/request`, { accept: false });
    expect((await downloadData(sender))['messages.json']).toEqual(before);
    expect((await downloadData(receiver))['messages.json']).toEqual({ conversations: [], myMessagesInChatsILeft: [] });
  });

  it('is not cut where the screens have pages', async () => {
    const player = await newPlayer();
    const other = await newPlayer();
    await t.db.insert(notifications).values(Array.from({ length: 60 }, () => ({ userId: player.id, type: 'friend_request' as const, data: {} })));
    for (let i = 0; i < 105; i++) {
      const [room] = await t.db.insert(conversations).values({ type: 'direct', pairKey: `${player.id}:page-${i}` }).$returningId();
      await t.db.insert(conversationMembers).values([player.id, other.id].map((userId) => ({ conversationId: room!.id, userId })));
    }
    const club = await createClub(t);
    const games = Array.from({ length: 105 }, (_, i) => ({
      clubId: club.clubId, courtId: club.courtId, kind: 'player' as const, organiserId: player.id,
      startsAt: new Date(Date.UTC(2020, 0, 1 + i, 10)), endsAt: new Date(Date.UTC(2020, 0, 1 + i, 11)),
    }));
    const ids = await t.db.insert(bookings).values(games).$returningId();
    await t.db.insert(bookingPlayers).values(ids.map(({ id }) => ({ bookingId: id, userId: player.id, status: 'joined' as const })));

    const data = await downloadData(player);
    expect(data['notifications.json']).toHaveLength(60);
    expect(data['messages.json'].conversations).toHaveLength(105);
    expect(data['matches.json']).toHaveLength(105);
  });

  it('holds friends, blocks, favourites and their own reports, without who reported them', async () => {
    const [me, friend, blocked, critic] = [await newPlayer(), await newPlayer(), await newPlayer(), await newPlayer()];
    const club = await createClub(t);
    await me.send('PUT', `/api/players/${friend.id}/friend`);
    await friend.send('PUT', `/api/players/${me.id}/friend`);
    await me.send('PUT', `/api/players/${blocked.id}/block`);
    await me.send('PUT', `/api/clubs/${club.clubId}/favourite`);
    await me.send('POST', `/api/players/${blocked.id}/report`, { reason: 'spam', details: 'my words' });
    await critic.send('POST', `/api/players/${me.id}/report`, { reason: 'abuse', details: 'their words' });
    await t.app.background.idle();

    const data = await downloadData(me);
    expect(data['social.json']).toMatchObject({
      friends: [friend.name],
      blockedByMe: [blocked.name],
      favouriteClubs: [{ name: club.name }],
      reportsIMade: [{ reason: 'spam', details: 'my words' }],
    });
    expect(Object.keys(data['social.json'].reportsIMade[0]).sort()).toEqual(['createdAt', 'details', 'reason']);
    expect(data['notifications.json']).toContainEqual(expect.objectContaining({ type: 'friend_accepted', from: friend.name }));
    expect(JSON.stringify(data)).not.toContain('their words');
    expect(JSON.stringify(data)).not.toContain(critic.name);
  });

  it('holds their own payments, refunds and invoices, and nobody else’s', async () => {
    const [payer, other] = [await newPlayer(), await newPlayer()];
    const club = await createClub(t, {}, true);
    await payer.send('PUT', '/api/billing/person', { county: 'CJ', city: 'Cluj-Napoca', address: '' });
    async function pay(player: Player, courtId: string, billTo: string) {
      const { booking, checkoutUrl } = (await player.send('POST', '/api/bookings', at(courtId, 18, { payment: 'full', billTo }))).json();
      await player.send('POST', `/api/simulated-payments/${checkoutUrl.split('/').at(-1)}`, { card: 'works' });
      await player.send('POST', `/api/bookings/${booking.id}/refresh-payment`);
      await t.app.background.idle();
      return booking.id as string;
    }
    const mine = await pay(payer, club.courtId, 'person');
    const theirs = await pay(other, club.smallCourtId, 'none');
    const [invoice] = (await club.send('GET', '/api/club/invoices')).json().todo;
    await club.send('PUT', `/api/club/invoices/${invoice.id}`, { number: 'EXP-1', version: invoice.version });
    const pdf = Buffer.from('%PDF-1.4 the invoice');
    const form = uploadForm(pdf);
    expect((await club.send('PUT', `/api/club/invoices/${invoice.id}/file`, form.payload, form.headers)).statusCode).toBe(200);
    await payer.send('POST', `/api/bookings/${mine}/cancel`);
    await t.app.background.idle();

    const files = await downloadFiles(payer);
    const list = JSON.parse(files.get('payments.json')!.toString());
    expect(list).toMatchObject([
      {
        bookingId: mine,
        status: 'paid',
        amountBani: 24_000,
        invoiceRequest: { type: 'person', name: payer.name },
        refunds: [{ amountBani: 24_000 }],
        documents: [{ number: 'EXP-1', file: expect.stringMatching(/^invoices\/invoice-.+\.pdf$/) }],
      },
    ]);
    expect(files.get(list[0].documents[0].file)).toEqual(pdf);
    expect(files.get('payments.json')!.toString()).not.toMatch(new RegExp(`${theirs}|sessionUrl|simulated-payment/`));
    const others = await downloadFiles(other);
    expect([...others.keys()].filter((name) => name.startsWith('invoices/'))).toEqual([]);
  });

  it('still arrives when a file is gone, and says which', async () => {
    const player = await newPlayer();
    await t.db.update(users).set({ avatarFile: 'gone.webp' }).where(eq(users.id, player.id));
    const data = await downloadData(player);
    expect(data['missing-files.txt']).toBe('photo.webp\n');
    expect(data['social.json']).toBeDefined();
  });
});

describe('other accounts', () => {
  it('give a club itself and not its customers', async () => {
    const club = await createClub(t, {}, true);
    const customer = await newPlayer();
    await customer.send('POST', '/api/bookings', at(club.courtId, 18));
    await club.send('POST', '/api/club/calendar', {
      ...at(club.smallCourtId, 18), kind: 'manual', customerName: 'Client Secret', customerPhone: '0711 222 333', note: null, price: null,
    });
    await t.db.insert(closures).values({ clubId: club.clubId, startDate: '2020-05-01', endDate: '2020-05-02', reason: 'Renovare' });
    await t.db.insert(courts).values({ clubId: club.clubId, name: 'Vechi', type: 'double', environment: 'indoor', archiveKey: 'old' });
    const form = await photo();
    expect((await club.send('POST', '/api/club/photos', form.payload, form.headers)).statusCode).toBeLessThan(300);

    const files = await downloadFiles(club);
    expect([...files.keys()]).toEqual(['CITESTE-MA.txt', 'account.json', 'club.json', 'photos/1.webp']);
    const data = JSON.parse(files.get('club.json')!.toString());
    expect(data).toMatchObject({
      name: club.name,
      settings: { payAtClub: true, canTakeCards: true },
      closures: [{ reason: 'Renovare' }],
      photos: ['photos/1.webp'],
    });
    expect(data.courts).toContainEqual(expect.objectContaining({ name: 'Vechi', isDeleted: true }));
    expect(data.prices).toContainEqual(expect.objectContaining({ from: '08:00', until: '14:00', pricePerHourBani: 10_000 }));
    const text = [...files].filter(([name]) => name.endsWith('.json')).map(([, content]) => content.toString()).join();
    for (const secret of ['Client Secret', '0711 222 333', customer.email, customer.name]) expect(text).not.toContain(secret);
  });

  it('work for a club account without a club, and for admins', async () => {
    const owner = await t.register({ accountType: 'club' });
    expect((await downloadData(owner))['club.json']).toBeNull();
    const admin = await newPlayer();
    await t.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.id));
    expect([...(await downloadFiles(admin)).keys()]).toEqual(['CITESTE-MA.txt', 'account.json']);
  });
});

describe('the ZIP file', () => {
  const build = async (entries: { name: string; content: Buffer }[]) => {
    const chunks: Buffer[] = [];
    for await (const chunk of zip(entries)) chunks.push(chunk);
    return unzip(Buffer.concat(chunks));
  };

  it('keeps bytes, empty files and names with diacritics', async () => {
    const entries = [
      { name: 'gol.txt', content: Buffer.alloc(0) },
      { name: 'dosar/ștampilă.bin', content: randomBytes(300_000) },
    ];
    expect(await build(entries)).toEqual(new Map(entries.map(({ name, content }) => [name, content])));
  });

  it('can be empty', async () => {
    expect((await build([])).size).toBe(0);
  });
});
