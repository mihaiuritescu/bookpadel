import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { oauthIdentities, users } from '../src/db/schema.ts';
import { CLIENT_ID, CLIENT_SECRET, startFakeGoogle } from './fake-google.ts';
import { createTestApp, PASSWORD, type TestApp } from './helpers.ts';

let t: TestApp;
let google: Awaited<ReturnType<typeof startFakeGoogle>>;
let plain: TestApp;
let counter = 0;

beforeAll(async () => {
  google = await startFakeGoogle();
  t = await createTestApp({ GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_CLIENT_SECRET: CLIENT_SECRET, GOOGLE_DISCOVERY_URL: google.discoveryUrl });
  plain = await createTestApp();
});
afterAll(async () => {
  await t.close();
  await plain.close();
  await google.close();
});

const newPerson = () => {
  const n = ++counter;
  return { sub: `google-${n}-${Date.now()}`, email: `g${n}-${Date.now()}@example.ro`, given_name: 'Ioana', family_name: 'Rus' };
};

/** The whole trip: to Google and back, with the claims Google would give. */
async function goThrough(
  claims: Record<string, unknown>,
  options: { next?: string; locale?: string; signWith?: 'good' | 'other'; browser?: ReturnType<TestApp['client']> } = {},
) {
  const browser = options.browser ?? t.client();
  const query = new URLSearchParams({ ...(options.next && { next: options.next }), ...(options.locale && { locale: options.locale }) });
  const start = await browser.send('GET', `/api/auth/google/start?${query}`);
  expect(start.statusCode).toBe(302);
  const { code, state } = google.approve(start.headers.location as string, claims, options.signWith);
  const callback = await browser.send('GET', `/api/auth/google/callback?${new URLSearchParams({ code, state })}`);
  return { browser, start, callback, location: callback.headers.location as string };
}

describe('logging in with Google', () => {
  it('goes to Google with state, nonce and a PKCE challenge', async () => {
    const { start } = await goThrough(newPerson());
    const url = new URL(start.headers.location as string);
    expect(url.origin).toBe(google.origin);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: CLIENT_ID,
      response_type: 'code',
      scope: 'openid email profile',
      code_challenge_method: 'S256',
      redirect_uri: 'http://localhost:5173/api/auth/google/callback',
    });
    expect(url.searchParams.get('state')!.length).toBeGreaterThan(30);
    expect(start.headers['set-cookie']).toMatch(/bp_google=.*HttpOnly.*SameSite=Lax/i);
  });

  it('is shown, and says it is not set up, when the keys are missing', async () => {
    const start = await plain.client().send('GET', '/api/auth/google/start');
    expect(start.statusCode).toBe(302);
    expect(start.headers.location).toBe('http://localhost:5173/login?google=not_configured');
  });

  it('creates a player, without a password, who starts at the welcome page', async () => {
    const person = newPerson();
    const { browser, location } = await goThrough(person, { locale: 'en' });
    expect(location).toBe('http://localhost:5173/welcome');
    expect(await browser.user()).toMatchObject({
      email: person.email,
      role: 'player',
      firstName: 'Ioana',
      lastName: 'Rus',
      locale: 'en',
      hasPassword: false,
      player: { level: null },
    });
    const [row] = await t.db.select().from(users).where(eq(users.email, person.email));
    expect(row!.passwordHash).toBeNull();
    const identities = await t.db.select().from(oauthIdentities).where(eq(oauthIdentities.userId, row!.id));
    expect(identities).toMatchObject([{ provider: 'google', subject: person.sub, email: person.email }]);
  });

  it('logs the same person in again, also when their address at Google changed', async () => {
    const person = newPerson();
    await goThrough(person);
    const again = await goThrough({ ...person, email: `changed-${person.email}` }, { next: '/bookings' });
    expect(again.location).toBe('http://localhost:5173/bookings');
    expect(await again.browser.user()).toMatchObject({ email: person.email });
    expect(await t.db.select().from(users).where(eq(users.email, `changed-${person.email}`))).toEqual([]);
  });

  it('links an account made with a password, by its verified address', async () => {
    const { email, user } = await t.register();
    const before = await user();
    const { browser, location } = await goThrough({ sub: `link-${email}`, email: email.toUpperCase(), given_name: 'Altcineva' });
    expect(location).toBe('http://localhost:5173/home');
    expect(await browser.user()).toMatchObject({ id: before.id, firstName: before.firstName, hasPassword: true });
    // The password still works.
    expect((await t.client().send('POST', '/api/auth/login', { email, password: PASSWORD })).statusCode).toBe(200);
  });

  it('does not log in with an address Google has not verified, and creates nothing', async () => {
    const person = newPerson();
    const { browser, location } = await goThrough({ ...person, email_verified: false });
    expect(location).toBe('http://localhost:5173/login?google=unverified');
    expect(await browser.user()).toBeNull();
    expect(await t.db.select().from(users).where(eq(users.email, person.email))).toEqual([]);
  });

  it('keeps a suspended account out', async () => {
    const person = newPerson();
    await goThrough(person);
    await t.db.update(users).set({ status: 'suspended' }).where(eq(users.email, person.email));
    const { browser, location } = await goThrough(person);
    expect(location).toBe('http://localhost:5173/login?google=suspended');
    expect(await browser.user()).toBeNull();
  });

  it('refuses a token that is forged, for another client, expired, or for another request', async () => {
    const cases: [string, Record<string, unknown>, 'good' | 'other'][] = [
      ['signed by someone else', {}, 'other'],
      ['for another client', { aud: 'someone-else' }, 'good'],
      ['from another issuer', { iss: 'https://evil.example' }, 'good'],
      ['expired', { exp: Math.floor(Date.now() / 1000) - 3600 }, 'good'],
      ['with another nonce', { nonce: 'not-the-one' }, 'good'],
    ];
    for (const [, claims, signWith] of cases) {
      const person = newPerson();
      const { browser, location } = await goThrough({ ...person, ...claims }, { signWith });
      expect(location).toBe('http://localhost:5173/login?google=failed');
      expect(await browser.user()).toBeNull();
      expect(await t.db.select().from(users).where(eq(users.email, person.email))).toEqual([]);
    }
  });

  it('answers only the browser that asked, and only once', async () => {
    const person = newPerson();
    const victim = t.client();
    const attacker = t.client();
    const start = await attacker.send('GET', '/api/auth/google/start');
    const { code, state } = google.approve(start.headers.location as string, person);
    const callback = `/api/auth/google/callback?${new URLSearchParams({ code, state })}`;
    // Someone else's browser, with no cookie of ours: the attacker's login must not land on the victim.
    expect((await victim.send('GET', callback)).headers.location).toBe('http://localhost:5173/login?google=failed');
    expect(await victim.user()).toBeNull();
    // The right browser, which still works once…
    expect((await attacker.send('GET', callback)).headers.location).toBe('http://localhost:5173/welcome');
    // …and not again.
    const second = t.client();
    expect((await second.send('GET', callback)).headers.location).toBe('http://localhost:5173/login?google=failed');
  });

  it('says so when the person cancels at Google', async () => {
    const browser = t.client();
    const start = await browser.send('GET', '/api/auth/google/start');
    const state = new URL(start.headers.location as string).searchParams.get('state')!;
    const callback = await browser.send('GET', `/api/auth/google/callback?${new URLSearchParams({ error: 'access_denied', state })}`);
    expect(callback.headers.location).toBe('http://localhost:5173/login?google=cancelled');
  });

  it('only goes on to pages of this site', async () => {
    for (const next of ['//evil.example', 'https://evil.example', '/\\evil.example', '/api/me']) {
      const { location } = await goThrough({ ...newPerson() }, { next });
      expect(location).toBe('http://localhost:5173/welcome');
      const existing = newPerson();
      await goThrough(existing);
      expect((await goThrough(existing, { next })).location).toBe('http://localhost:5173/home');
    }
  });

  it('gives a password only through the email link, and then both ways work', async () => {
    const person = newPerson();
    const { browser } = await goThrough(person);
    expect((await t.client().send('POST', '/api/auth/login', { email: person.email, password: PASSWORD })).statusCode).toBe(401);
    // What needs a password refuses, as it would for a wrong one.
    expect((await browser.send('POST', '/api/me/export', { password: PASSWORD })).statusCode).toBe(400);
    expect((await browser.send('POST', '/api/auth/change-password', { currentPassword: PASSWORD, newPassword: `${PASSWORD} 2` })).statusCode).toBe(400);

    await t.client().send('POST', '/api/auth/forgot-password', { email: person.email });
    await t.app.background.idle();
    const token = t.tokenFromLastMail(person.email);
    expect((await t.client().send('POST', '/api/auth/reset-password', { token, password: PASSWORD })).statusCode).toBe(204);
    expect((await t.client().send('POST', '/api/auth/login', { email: person.email, password: PASSWORD })).statusCode).toBe(200);
    expect((await goThrough(person)).location).toBe('http://localhost:5173/home');
  });

  it('is erased with the account', async () => {
    const person = newPerson();
    const { browser } = await goThrough(person);
    const [row] = await t.db.select().from(users).where(eq(users.email, person.email));
    await t.client().send('POST', '/api/auth/forgot-password', { email: person.email });
    await t.app.background.idle();
    await t.client().send('POST', '/api/auth/reset-password', { token: t.tokenFromLastMail(person.email), password: PASSWORD });
    const login = t.client();
    await login.send('POST', '/api/auth/login', { email: person.email, password: PASSWORD });
    const plan = (await login.send('GET', '/api/me/deletion')).json();
    expect((await login.send('POST', '/api/me/deletion', { password: PASSWORD, version: plan.version, deleteMessages: false })).statusCode).toBe(204);
    await t.app.background.idle();
    expect(await t.db.select().from(oauthIdentities).where(and(eq(oauthIdentities.userId, row!.id)))).toEqual([]);
    expect(await browser.user()).toBeNull();
  });
});
