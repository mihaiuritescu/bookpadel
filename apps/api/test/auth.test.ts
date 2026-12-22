import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pendingRegistrations, users } from '../src/db/schema.ts';
import { createTestApp, PASSWORD, type TestApp } from './helpers.ts';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const login = (email: string, password = PASSWORD) => {
  const browser = t.client();
  return browser.send('POST', '/api/auth/login', { email, password }).then((response) => ({ ...browser, response }));
};

describe('registration', () => {
  it('creates the account only when the emailed link is used', async () => {
    const { email, send, user } = await t.requestRegistration();
    expect(await user()).toBeNull();
    expect((await login(email)).response.statusCode).toBe(401);

    const token = t.tokenFromLastMail(email);
    const response = await send('POST', '/api/auth/complete-registration', { token, password: PASSWORD });
    expect(response.statusCode).toBe(201);
    // Only the flag that says whether one is set, never a hash.
    expect(response.body.replace('"hasPassword":true', '')).not.toMatch(/password|hash/i);
    expect(await user()).toMatchObject({ email, role: 'player', player: { level: null, preferredSide: null } });
  });

  it('answers the same for new and existing addresses, and tells only the owner', async () => {
    const { email } = await t.register();
    const existing = await t.requestRegistration({ email: email.toUpperCase(), firstName: 'Intrus' });
    const unknown = await t.requestRegistration();
    expect(existing.response.statusCode).toBe(204);
    expect(unknown.response.statusCode).toBe(204);
    expect(existing.response.body).toBe(unknown.response.body);
    const mail = t.mails.findLast((candidate) => candidate.to === email);
    expect(mail?.subject).toBe('Ai deja un cont BookPadel');
    expect(mail?.text).not.toMatch(/token|Intrus/);
  });

  it('gives an address to whoever opens its inbox first, once', async () => {
    const first = await t.requestRegistration();
    const firstToken = t.tokenFromLastMail(first.email);
    await t.requestRegistration({ email: first.email, firstName: 'Ana' });
    const secondToken = t.tokenFromLastMail(first.email);
    const complete = (token: string) =>
      t.client().send('POST', '/api/auth/complete-registration', { token, password: PASSWORD });
    expect((await complete(secondToken)).json().user.firstName).toBe('Ana');
    expect((await complete(secondToken)).json().error.code).toBe('token_invalid');
    expect((await complete(firstToken)).json().error.code).toBe('token_invalid');
  });

  it('rejects expired links', async () => {
    const { email, send } = await t.requestRegistration();
    await t.db
      .update(pendingRegistrations)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(pendingRegistrations.email, email));
    const token = t.tokenFromLastMail(email);
    const response = await send('POST', '/api/auth/complete-registration', { token, password: PASSWORD });
    expect(response.json().error.code).toBe('token_invalid');
  });

  it('creates club accounts without a player profile', async () => {
    const { user } = await t.register({ accountType: 'club' });
    expect(await user()).toMatchObject({ role: 'club', player: null });
  });

  it('does not let anyone register as admin', async () => {
    const { response } = await t.requestRegistration({ accountType: 'admin' });
    expect(response.statusCode).toBe(400);
  });

  it('reports which fields are wrong', async () => {
    const { response } = await t.requestRegistration({ email: 'nope', firstName: '<b>Ana</b>' });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toEqual({
      code: 'validation_failed',
      fields: { email: 'email_invalid', firstName: 'name_invalid' },
    });
  });

  it('writes the email in the chosen language', async () => {
    const romanian = await t.requestRegistration();
    const english = await t.requestRegistration({ locale: 'en' });
    const subject = (to: string) => t.mails.find((mail) => mail.to === to)?.subject;
    expect(subject(romanian.email)).toBe('Finalizează crearea contului');
    expect(subject(english.email)).toBe('Finish creating your account');
  });

  it('does not let anyone flood an inbox, even from many addresses', async () => {
    const { email } = await t.requestRegistration();
    await t.requestRegistration({ email });
    await t.client().send('POST', '/api/auth/forgot-password', { email });
    const blocked = await t.requestRegistration({ email });
    expect(blocked.response.statusCode).toBe(429);
  });
});

describe('login', () => {
  it('gives the same answer for a wrong password and an unknown address', async () => {
    const { email } = await t.register();
    const wrong = await login(email, 'wrong password');
    const unknown = await login('nobody@example.ro');
    expect(wrong.response.statusCode).toBe(401);
    expect(wrong.response.body).toBe(unknown.response.body);
  });

  it('ends the session on logout', async () => {
    const { email } = await t.register();
    const browser = await login(email);
    expect((await browser.user()).email).toBe(email);
    await browser.send('POST', '/api/auth/logout');
    expect(await browser.user()).toBeNull();
  });

  it('sets a cookie that scripts cannot read', async () => {
    const { response } = await t.register();
    expect(response.headers['set-cookie']).toMatch(/HttpOnly; SameSite=Lax/);
  });

  it('blocks suspended users, including sessions that are already open', async () => {
    const { email, user } = await t.register();
    await t.db.update(users).set({ status: 'suspended' }).where(eq(users.email, email));
    expect(await user()).toBeNull();
    expect((await login(email)).response.json().error.code).toBe('account_suspended');
  });

  it('slows down password guessing', async () => {
    const { email } = await t.register();
    const browser = t.client();
    const attempt = () => browser.send('POST', '/api/auth/login', { email, password: 'guess' });
    for (let i = 0; i < 10; i++) expect((await attempt()).statusCode).toBe(401);
    const blocked = await attempt();
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.code).toBe('rate_limited');
  });

  it('slows down trying one password on many accounts', async () => {
    const browser = t.client();
    const attempt = (i: number) =>
      browser.send('POST', '/api/auth/login', { email: `victim${i}@example.ro`, password: 'Parola12345' });
    for (let i = 0; i < 30; i++) expect((await attempt(i)).statusCode).toBe(401);
    expect((await attempt(30)).statusCode).toBe(429);
  });

  it('only believes a trusted proxy about who the client is', async () => {
    const attempts = async (from: string) => {
      const browser = t.client(from);
      const codes = new Set<number>();
      for (let i = 0; i < 31; i++) {
        const body = { email: `someone${i}@example.ro`, password: 'guess' };
        const headers = { 'x-forwarded-for': `198.51.100.${i}` };
        codes.add((await browser.send('POST', '/api/auth/login', body, headers)).statusCode);
      }
      return [...codes];
    };
    expect(await attempts('192.0.2.77')).toEqual([401, 429]);
    expect(await attempts('10.0.0.1')).toEqual([401]);
  });

  it('refuses requests coming from another website', async () => {
    const { send, user } = await t.register();
    const forged = await send('POST', '/api/auth/logout', undefined, {
      origin: 'https://evil.example',
      host: 'localhost:5173',
    });
    expect(forged.statusCode).toBe(403);
    expect(await user()).not.toBeNull();
    const genuine = await send('POST', '/api/auth/logout', undefined, {
      origin: 'http://localhost:5173',
      host: 'localhost:5173',
    });
    expect(genuine.statusCode).toBe(204);
  });
});

describe('passwords', () => {
  it('resets by email and logs out every device', async () => {
    const { email, user } = await t.register();
    const visitor = t.client();
    expect((await visitor.send('POST', '/api/auth/forgot-password', { email })).statusCode).toBe(204);
    await t.app.background.idle();
    await visitor.send('POST', '/api/auth/reset-password', {
      token: t.tokenFromLastMail(email),
      password: 'a brand new password',
    });
    expect(await user()).toBeNull();
    expect((await login(email)).response.statusCode).toBe(401);
    expect((await login(email, 'a brand new password')).response.statusCode).toBe(200);
  });

  it('does not reveal whether an address has an account', async () => {
    const before = t.mails.length;
    const response = await t.client().send('POST', '/api/auth/forgot-password', { email: 'ghost@example.ro' });
    await t.app.background.idle();
    expect(response.statusCode).toBe(204);
    expect(t.mails).toHaveLength(before);
  });

  it('changes the password, keeping only the current device logged in', async () => {
    const { email, send, user } = await t.register();
    const otherDevice = await login(email);
    const wrong = await send('POST', '/api/auth/change-password', {
      currentPassword: 'not it',
      newPassword: 'a brand new password',
    });
    expect(wrong.json().error.code).toBe('wrong_password');
    const changed = await send('POST', '/api/auth/change-password', {
      currentPassword: PASSWORD,
      newPassword: 'a brand new password',
    });
    expect(changed.statusCode).toBe(204);
    expect((await user()).email).toBe(email);
    expect(await otherDevice.user()).toBeNull();
  });
});
