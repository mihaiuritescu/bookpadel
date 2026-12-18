import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accountDeletions, authTokens, barredAddresses, bookings, deletedIdentities, users } from '../src/db/schema.ts';
import { at, createClub } from './club-helpers.ts';
import { unzip } from './export-helpers.ts';
import { createTestApp, PASSWORD, type TestApp } from './helpers.ts';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp({ PRIVACY_EMAIL: 'date@bookpadel.example' });
});
afterAll(() => t.close());

const idle = () => t.app.background.idle();
let counter = 0;
const letters = () => [...String(++counter).padStart(4, '0')].map((digit) => 'bcdfghjklm'[Number(digit)]).join('');
type Player = Awaited<ReturnType<typeof newPlayer>>;
async function newPlayer() {
  const player = await t.register({ firstName: `Dq${letters()}`, lastName: 'Cerere' });
  return { ...player, id: (await player.user()).id as string };
}
async function newAdmin() {
  const admin = await newPlayer();
  await t.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.id));
  return admin;
}
async function suspended() {
  const [player, admin] = [await newPlayer(), await newAdmin()];
  expect((await admin.send('PUT', `/api/admin/players/${player.id}/suspended`, { suspended: true })).statusCode).toBe(204);
  return { player, admin };
}
async function linkFor(player: Player, admin: Player): Promise<string> {
  expect((await admin.send('POST', '/api/admin/data-requests/link', { email: player.email })).statusCode).toBe(204);
  return t.tokenFromLastMail(player.email);
}
async function deleteByLink(token: string, deleteMessages = false) {
  const { version } = (await t.client().send('POST', '/api/data-request', { token })).json();
  const response = await t.client().send('POST', '/api/data-request/delete', { token, version, deleteMessages });
  await idle();
  return response;
}
async function tryToRegister(email: string) {
  const browser = t.client();
  await browser.send('POST', '/api/auth/register', { accountType: 'player', firstName: 'Iar', lastName: 'Eu', email, locale: 'ro' });
  await idle();
  return t.mails.findLast((mail) => mail.to === email)!;
}

describe('the admin’s tool', () => {
  it('is only for admins', async () => {
    const player = await newPlayer();
    for (const path of ['lookup', 'link', 'allow']) {
      const body = { email: player.email };
      expect((await player.send('POST', `/api/admin/data-requests/${path}`, body)).statusCode).toBe(403);
      expect((await t.client().send('POST', `/api/admin/data-requests/${path}`, body)).statusCode).toBe(401);
    }
  });

  it('says whether there is an account, and no more about it', async () => {
    const { player, admin } = await suspended();
    const found = (await admin.send('POST', '/api/admin/data-requests/lookup', { email: player.email })).json();
    expect(found.account).toMatchObject({ role: 'player', isSuspended: true });
    expect(Object.keys(found.account).sort()).toEqual(['createdAt', 'isSuspended', 'name', 'role']);
    const none = (await admin.send('POST', '/api/admin/data-requests/lookup', { email: 'nimeni@example.ro' })).json();
    expect(none).toEqual({ account: null, barred: null });
  });

  it('sends the link only to the account’s own address', async () => {
    const { player, admin } = await suspended();
    const before = t.mails.length;
    const response = await admin.send('POST', '/api/admin/data-requests/link', { email: player.email });
    expect(response.body).toBe('');
    expect(t.mails.slice(before).map((mail) => mail.to)).toEqual([player.email]);
  });

  it('sends none for who can log in, for clubs, and for nobody', async () => {
    const [admin, active, club] = [await newAdmin(), await newPlayer(), await createClub(t)];
    for (const email of [active.email, club.email, 'nimeni@example.ro']) {
      expect((await admin.send('POST', '/api/admin/data-requests/link', { email })).statusCode).toBe(404);
    }
  });
});

describe('the link', () => {
  it('gives a suspended player their data', async () => {
    const { player, admin } = await suspended();
    const token = await linkFor(player, admin);
    const browser = t.client();
    expect((await browser.send('GET', '/api/data-request/export')).statusCode).toBe(403);
    const prepared = await browser.send('POST', '/api/data-request/export', { token });
    expect(prepared.cookies.find(({ name }) => name === 'bp_data_request')).toMatchObject({
      path: '/api/data-request/export', httpOnly: true, sameSite: 'Strict', maxAge: 300,
    });
    const download = await browser.send('GET', '/api/data-request/export');
    expect(download.headers['content-type']).toBe('application/zip');
    const account = JSON.parse(unzip(download.rawPayload).get('account.json')!.toString());
    expect(account).toMatchObject({ id: player.id, email: player.email });
    // It is no login.
    expect(await browser.user()).toBeNull();
    expect((await browser.send('GET', '/api/me/export')).statusCode).toBe(401);
  });

  it('works for 7 days', async () => {
    const { player, admin } = await suspended();
    const token = await linkFor(player, admin);
    await t.db.update(authTokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(authTokens.userId, player.id));
    expect((await t.client().send('POST', '/api/data-request', { token })).json().error.code).toBe('token_invalid');
  });

  it('stops working when the suspension is lifted, also for a download already prepared', async () => {
    const { player, admin } = await suspended();
    const token = await linkFor(player, admin);
    const browser = t.client();
    await browser.send('POST', '/api/data-request/export', { token });
    await admin.send('PUT', `/api/admin/players/${player.id}/suspended`, { suspended: false });
    expect((await browser.send('GET', '/api/data-request/export')).statusCode).toBe(403);
    expect((await browser.send('POST', '/api/data-request', { token })).json().error.code).toBe('token_invalid');
  });

  it('is no password reset, and a reset link is no data link', async () => {
    const { player, admin } = await suspended();
    const token = await linkFor(player, admin);
    const reset = await t.client().send('POST', '/api/auth/reset-password', { token, password: 'another long password' });
    expect(reset.json().error.code).toBe('token_invalid');

    const active = await newPlayer();
    await t.client().send('POST', '/api/auth/forgot-password', { email: active.email });
    await idle();
    await t.db.update(users).set({ status: 'suspended' }).where(eq(users.id, active.id));
    const other = await t.client().send('POST', '/api/data-request', { token: t.tokenFromLastMail(active.email) });
    expect(other.json().error.code).toBe('token_invalid');
  });

  it('deletes the account, and says so in the last email', async () => {
    const { player, admin } = await suspended();
    const club = await createClub(t);
    await t.db.update(users).set({ status: 'active' }).where(eq(users.id, player.id));
    const login = t.client();
    await login.send('POST', '/api/auth/login', { email: player.email, password: PASSWORD });
    const { id } = (await login.send('POST', '/api/bookings', at(club.courtId, 18))).json().booking;
    await t.db.update(users).set({ status: 'suspended' }).where(eq(users.id, player.id));

    const token = await linkFor(player, admin);
    expect((await t.client().send('POST', '/api/data-request', { token })).json().cancels).toMatchObject([{ id }]);
    expect((await deleteByLink(token)).statusCode).toBe(204);
    expect((await t.db.select().from(users).where(eq(users.id, player.id)))[0]).toMatchObject({ status: 'deleted', firstName: '' });
    expect((await t.db.select().from(bookings).where(eq(bookings.id, id)))[0]!.status).toBe('cancelled');
    const last = t.mails.findLast((mail) => mail.to === player.email && mail.subject.includes('a fost șters'))!;
    expect(last.text).toContain('amprentă');
    expect((await t.client().send('POST', '/api/data-request', { token })).statusCode).toBe(400);
  });
});

describe('an address deleted while suspended', () => {
  it('cannot come straight back, and the form does not say so', async () => {
    const { player, admin } = await suspended();
    const reporter = await newPlayer();
    await reporter.send('POST', `/api/players/${player.id}/report`, { reason: 'spam', details: '' });
    await deleteByLink(await linkFor(player, admin));

    const form = { accountType: 'player', firstName: 'Iar', lastName: 'Eu', email: player.email, locale: 'ro' };
    const answer = await t.client().send('POST', '/api/auth/register', form);
    const normal = await t.client().send('POST', '/api/auth/register', { ...form, email: `nou-${Date.now()}@example.ro` });
    expect([answer.statusCode, answer.body]).toEqual([normal.statusCode, normal.body]);
    await idle();
    const mail = t.mails.findLast((item) => item.to === player.email)!;
    expect(mail.text).not.toContain('#token=');
    expect(mail.text).toContain('date@bookpadel.example');

    const found = (await admin.send('POST', '/api/admin/data-requests/lookup', { email: player.email })).json();
    expect(found).toMatchObject({ account: null, barred: { reason: 'spam' } });
    expect(JSON.stringify(await t.db.select().from(barredAddresses))).not.toContain(player.email);
  });

  it('refuses a registration link from before', async () => {
    const { player, admin } = await suspended();
    const token = await linkFor(player, admin);
    await deleteByLink(token);
    await admin.send('POST', '/api/admin/data-requests/allow', { email: player.email });
    const registration = (await tryToRegister(player.email)).text.match(/#token=([\w-]+)/)![1];

    const { createHmac } = await import('node:crypto');
    const emailHash = createHmac('sha256', 'a key only for tests, long enough for production').update(player.email).digest('hex');
    await t.db.insert(barredAddresses).values({ emailHash, since: new Date(), until: new Date(Date.now() + 86_400_000) });
    const response = await t.client().send('POST', '/api/auth/complete-registration', { token: registration, password: PASSWORD });
    expect(response.json().error.code).toBe('token_invalid');
  });

  it('can be allowed again by an admin', async () => {
    const { player, admin } = await suspended();
    await deleteByLink(await linkFor(player, admin));
    expect((await admin.send('POST', '/api/admin/data-requests/allow', { email: player.email })).statusCode).toBe(204);
    expect((await tryToRegister(player.email)).text).toContain('#token=');
  });

  it('is not what happens to a player who was not suspended', async () => {
    const player = await newPlayer();
    const { version } = (await player.send('GET', '/api/me/deletion')).json();
    await player.send('POST', '/api/me/deletion', { password: PASSWORD, version, deleteMessages: false });
    await idle();
    expect((await tryToRegister(player.email)).text).toContain('#token=');
  });
});

describe('after restoring a backup', () => {
  it('deletes again as of then, without writing to anyone', async () => {
    const player = await newPlayer();
    const club = await createClub(t, {}, true);
    const { booking, checkoutUrl } = (await player.send('POST', '/api/bookings', at(club.courtId, 18, { payment: 'full' }))).json();
    await player.send('POST', `/api/simulated-payments/${checkoutUrl.split('/').at(-1)}`, { card: 'works' });
    await player.send('POST', `/api/bookings/${booking.id}/refresh-payment`);
    await idle();

    const deletedAt = new Date(Date.now() - 60 * 60_000);
    // The deadline passed since: they deleted in time.
    await t.db.update(bookings).set({ freeCancelUntil: new Date(Date.now() - 60_000) }).where(eq(bookings.id, booking.id));
    const before = t.mails.length;
    expect(await t.app.deletion.deleteAgain(player.id, deletedAt, false)).toBe(true);
    await idle();

    expect((await t.db.select().from(users).where(eq(users.id, player.id)))[0]!.status).toBe('deleted');
    expect((await t.db.select().from(deletedIdentities).where(eq(deletedIdentities.userId, player.id)))[0]!.email).toBe(player.email);
    expect((await t.db.select().from(accountDeletions).where(eq(accountDeletions.userId, player.id)))[0]!.deletedAt).toEqual(deletedAt);
    expect((await t.db.select().from(bookings).where(eq(bookings.id, booking.id)))[0]).toMatchObject({ status: 'cancelled', paymentState: 'settled' });
    expect(t.mails.slice(before).filter((mail) => mail.to === player.email)).toEqual([]);
    expect(await t.app.deletion.deleteAgain(player.id, deletedAt, false)).toBe(false);
  });
});

it('says where to write', async () => {
  expect((await t.client().send('GET', '/api/contact')).json()).toEqual({ privacyEmail: 'date@bookpadel.example' });
});

it.each(['short', 'only-for-development-not-for-production'])('production does not start with the hash key "%s"', async (key) => {
  await expect(createTestApp({ NODE_ENV: 'production', EMAIL_HASH_KEY: key })).rejects.toThrow('EMAIL_HASH_KEY');
});
