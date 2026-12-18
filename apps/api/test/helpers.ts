import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { InjectOptions } from 'fastify';
import { Redis } from 'ioredis';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { createDb } from '../src/db/client.ts';
import type { Mail } from '../src/lib/mailer.ts';
import { TEST_DATABASE_URL, TEST_REDIS_URL } from './env.ts';

export const PASSWORD = 'correct horse battery';

export async function createTestApp(env: Record<string, string> = {}) {
  const uploadsDir = await mkdtemp(join(tmpdir(), 'bookpadel-'));
  const privateDir = await mkdtemp(join(tmpdir(), 'bookpadel-private-'));
  const config = loadConfig({
    NODE_ENV: 'test',
    APP_URL: 'http://localhost:5173',
    DATABASE_URL: TEST_DATABASE_URL,
    REDIS_URL: TEST_REDIS_URL,
    SMTP_URL: 'smtp://unused',
    UPLOADS_DIR: uploadsDir,
    PRIVATE_DIR: privateDir,
    COOKIE_SECURE: 'false',
    EMAIL_HASH_KEY: 'a key only for tests, long enough for production',
    TRUSTED_PROXIES: '10.0.0.1',
    // Nothing listens here: tests never ask the real tax office.
    ANAF_PUBLIC_URL: 'http://127.0.0.1:9',
    ...env,
  });
  const { db, close } = createDb(config.DATABASE_URL);
  const redis = new Redis(config.REDIS_URL);
  await redis.flushdb();
  const mails: Mail[] = [];
  const mailer = { send: async (mail: Mail) => void mails.push(mail) };
  const app = await buildApp({ config, db, redis, mailer, logger: false });

  let counter = 0;

  /** A browser with its own IP address and cookie jar. */
  const client = (remoteAddress = `203.0.113.${++counter}`) => {
    let cookies: Record<string, string> = {};
    const send = async (
      method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
      url: string,
      payload?: InjectOptions['payload'],
      headers: Record<string, string> = {},
    ) => {
      const response = await app.inject({ method, url, payload, headers, cookies, remoteAddress });
      for (const { name, value } of response.cookies) {
        if (value) cookies = { ...cookies, [name]: value };
        else cookies = Object.fromEntries(Object.entries(cookies).filter(([key]) => key !== name));
      }
      return response;
    };
    return { send, user: async () => (await send('GET', '/api/auth/session')).json().user };
  };

  const requestRegistration = async (overrides: Record<string, unknown> = {}) => {
    const browser = client();
    const email = `user${counter}-${Date.now()}@example.ro`;
    const response = await browser.send('POST', '/api/auth/register', {
      accountType: 'player',
      firstName: 'Ștefan',
      lastName: 'Popa',
      email,
      locale: 'ro',
      ...overrides,
    });
    await app.background.idle();
    return { ...browser, email, response };
  };

  /** Goes through the whole flow and returns a logged-in browser. */
  const register = async (overrides: Record<string, unknown> = {}) => {
    const { email, send, user } = await requestRegistration(overrides);
    const token = tokenFromLastMail(email);
    const response = await send('POST', '/api/auth/complete-registration', { token, password: PASSWORD });
    return { email, send, user, response };
  };

  const tokenFromLastMail = (to: string) => {
    const mail = mails.findLast((candidate) => candidate.to === to);
    const token = mail?.text.match(/#token=([\w-]+)/)?.[1];
    if (!token) throw new Error(`No link was emailed to ${to}`);
    return token;
  };

  return {
    app,
    simulated: app.simulatedPayments,
    db,
    mails,
    /** The app sends through this object, so replacing `send` breaks sending on purpose. */
    mailer,
    uploadsDir,
    privateDir,
    client,
    requestRegistration,
    register,
    tokenFromLastMail,
    async close() {
      await app.close();
      await close();
      redis.disconnect();
      await rm(uploadsDir, { recursive: true, force: true });
      await rm(privateDir, { recursive: true, force: true });
    },
  };
}

export type TestApp = Awaited<ReturnType<typeof createTestApp>>;

/** The body a browser sends when a file is picked. */
export function uploadForm(content: Buffer) {
  const boundary = 'test-boundary';
  const head = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="me.png"\r\nContent-Type: image/png\r\n\r\n`;
  return {
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([Buffer.from(head), content, Buffer.from(`\r\n--${boundary}--\r\n`)]),
  };
}
