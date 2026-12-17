import { randomBytes } from 'node:crypto';
import { createServer, type AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { eq } from 'drizzle-orm';
import { Redis } from 'ioredis';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { authTokens, users } from '../src/db/schema.ts';
import { ImageStore } from '../src/lib/images.ts';
import { createSmtpMailer } from '../src/lib/mailer.ts';
import { hashToken } from '../src/lib/secrets.ts';
import { TEST_DATABASE_URL, TEST_REDIS_URL } from './env.ts';
import { createTestApp, PASSWORD, type TestApp } from './helpers.ts';

const argon = vi.hoisted(() => ({ calls: 0, running: 0, most: 0 }));
vi.mock('@node-rs/argon2', async (original) => {
  const real = await original<typeof import('@node-rs/argon2')>();
  async function counted<T>(work: () => Promise<T>): Promise<T> {
    argon.calls++;
    argon.most = Math.max(argon.most, ++argon.running);
    try {
      return await work();
    } finally {
      argon.running--;
    }
  }
  return {
    ...real,
    hash: (...args: Parameters<typeof real.hash>) => counted(() => real.hash(...args)),
    verify: (...args: Parameters<typeof real.verify>) => counted(() => real.verify(...args)),
  };
});

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
afterEach(() => vi.restoreAllMocks());

const token = () => randomBytes(32).toString('base64url');
const address = (i: number) => `198.18.${Math.floor(i / 250)}.${(i % 250) + 1}`;

describe('password work', () => {
  it.each(['reset-password', 'complete-registration'])('is not done for %s links that do not exist', async (path) => {
    argon.calls = 0;
    for (let round = 0; round < 10; round++) {
      const answers = await Promise.all(
        Array.from({ length: 50 }, (_, i) =>
          t.client(address(round * 50 + i)).send('POST', `/api/auth/${path}`, { token: token(), password: PASSWORD }),
        ),
      );
      for (const answer of answers) expect(answer.json().error.code).toBe('token_invalid');
    }
    expect(argon.calls).toBe(0);
  });

  it.each(['reset-password', 'complete-registration'])('has its own limit per address for %s', async (path) => {
    const browser = t.client(path === 'reset-password' ? '198.19.0.1' : '198.19.0.2');
    const send = () => browser.send('POST', `/api/auth/${path}`, { token: token(), password: PASSWORD });
    for (let i = 0; i < 30; i++) expect((await send()).statusCode).toBe(400);
    expect((await send()).json().error.code).toBe('rate_limited');
  });

  it('is never more than two at once, for logins too', async () => {
    const { email } = await t.register();
    argon.most = 0;
    const answers = await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        t.client(`198.19.1.${i + 1}`).send('POST', '/api/auth/login', {
          email: i % 2 ? email : `nobody${i}@example.ro`,
          password: i % 3 ? 'guess' : PASSWORD,
        }),
      ),
    );
    expect(answers.filter((answer) => answer.statusCode === 200)).toHaveLength(5);
    expect(argon.most).toBe(2);
  });

  it('lets a link work once, however often it is sent at the same moment', async () => {
    const { email } = await t.register();
    const [user] = await t.db.select().from(users).where(eq(users.email, email));
    const link = token();
    await t.db.insert(authTokens).values({
      userId: user!.id, type: 'reset_password', tokenHash: hashToken(link), expiresAt: new Date(Date.now() + 60_000),
    });
    const answers = await Promise.all(
      [1, 2, 3, 4, 5].map((i) =>
        t.client(`198.19.2.${i}`).send('POST', '/api/auth/reset-password', { token: link, password: `new password ${i} long` }),
      ),
    );
    expect(answers.map((answer) => answer.statusCode).sort()).toEqual([204, 400, 400, 400, 400]);
  });

  it('refuses links that have expired', async () => {
    const { email } = await t.register();
    const [user] = await t.db.select().from(users).where(eq(users.email, email));
    const link = token();
    await t.db.insert(authTokens).values({
      userId: user!.id, type: 'reset_password', tokenHash: hashToken(link), expiresAt: new Date(Date.now() - 1000),
    });
    argon.calls = 0;
    const answer = await t.client('198.19.2.9').send('POST', '/api/auth/reset-password', { token: link, password: PASSWORD });
    expect(answer.json().error.code).toBe('token_invalid');
    expect(argon.calls).toBe(0);
  });
});

describe('suspension', () => {
  it('ends sessions for good', async () => {
    const [admin, player] = [await t.register(), await t.register()];
    await t.db.update(users).set({ role: 'admin' }).where(eq(users.email, admin.email));
    const { id } = await player.user();
    for (const suspended of [true, false]) {
      expect((await admin.send('PUT', `/api/admin/players/${id}/suspended`, { suspended })).statusCode).toBe(204);
    }
    expect(await player.user()).toBeNull();
    const again = await t.client().send('POST', '/api/auth/login', { email: player.email, password: PASSWORD });
    expect(again.statusCode).toBe(200);
  });
});

describe('trusted proxies in production', () => {
  const start = async (TRUSTED_PROXIES: string, NODE_ENV = 'production') => {
    const app = await createTestApp({ TRUSTED_PROXIES, NODE_ENV });
    await app.close();
  };

  it.each([
    '',
    '  ',
    '0.0.0.0/1,128.0.0.0/1',
    '0.0.0.0/128.0.0.0',
    '10.0.0.1, 64.0.0.0/7',
    '10.0.0.0/254.0.0.0',
    '10.0.0.0/255.0.255.0',
    '::/1',
    '2000::/15',
    // All of IPv4, written as IPv6.
    '::ffff:0.0.0.0/96',
    '::ffff:0:0/96',
    '::ffff:128.0.0.0/97',
    'not an address',
  ])('refuse to start with "%s"', async (value) => {
    await expect(start(value)).rejects.toThrow('TRUSTED_PROXIES');
  });

  it.each([
    'loopback',
    'uniquelocal, loopback, linklocal',
    '10.0.0.1',
    '10.0.0.0/8',
    '10.0.0.0/255.0.0.0',
    '173.245.48.0/20,104.16.0.0/13,2400:cb00::/32,2a06:98c0::/29',
    '::ffff:10.0.0.0/104',
    '::ffff:10.0.0.1',
  ])('start with "%s"', async (value) => {
    await expect(start(value)).resolves.toBeUndefined();
  });

  it('are not needed in development', async () => {
    await expect(start('', 'development')).resolves.toBeUndefined();
  });
});

describe('logged errors', () => {
  it('never show the values of a query', async () => {
    let logged = '';
    const stream = new Writable({
      write(chunk, _encoding, done) {
        logged += chunk;
        done();
      },
    });
    const redis = new Redis(TEST_REDIS_URL);
    const config = loadConfig({
      NODE_ENV: 'test', APP_URL: 'http://localhost:5173', DATABASE_URL: TEST_DATABASE_URL, REDIS_URL: TEST_REDIS_URL,
      SMTP_URL: 'smtp://unused', UPLOADS_DIR: t.uploadsDir, PRIVATE_DIR: t.privateDir,
    });
    const app = await buildApp({ config, db: t.db, redis, mailer: { send: async () => {} }, logger: { level: 'error', stream } });

    const { email } = await t.register();
    // A value can look like a line of a stack trace.
    const secret = 'SECRET-HASH\n    at SECRET-FRAME (secret.ts:1:1)';
    const failing = () =>
      t.db.insert(users).values({ email, passwordHash: secret, role: 'player', firstName: 'SECRET-NAME', lastName: 'X', locale: 'ro' });
    app.get('/fails', async () => {
      await failing();
    });
    app.get('/fails-wrapped', async () => {
      await failing().catch((cause: unknown) => {
        throw new Error('Could not save', { cause });
      });
    });
    app.get('/fails-redis', async () => {
      await redis.hset('hardening-test', 'field', 'x');
      await redis.incrby('hardening-test', 'SECRET-ARGUMENT');
    });
    for (const url of ['/fails', '/fails-wrapped', '/fails-redis']) expect((await app.inject({ url })).statusCode).toBe(500);
    app.background.run('failing in the background', async () => {
      await t.db.transaction(async (tx) => {
        await tx.update(users).set({ passwordHash: secret, lastName: 'SECRET-TOO-LONG'.repeat(10) }).where(eq(users.email, email));
      });
    });
    await app.background.idle();
    await app.close();
    redis.disconnect();

    expect(logged).not.toContain('SECRET');
    expect(logged).not.toContain(email);
    // Still enough to find the problem.
    const lines = logged.trim().split('\n').map((line) => JSON.parse(line));
    expect(lines).toHaveLength(4);
    expect(lines[0].err).toMatchObject({ code: 'ER_DUP_ENTRY', query: expect.stringMatching(/^insert into/) });
    expect(lines[0].err.stack).toMatch(/\n\s+at /);
    expect(lines[1].err).toMatchObject({ code: 'ER_DUP_ENTRY' });
    expect(lines[2].err).toMatchObject({ code: 'ERR', command: 'incrby' });
    expect(lines[3]).toMatchObject({ task: 'failing in the background', err: { code: 'ER_DATA_TOO_LONG' } });
  });
});

describe('failed emails', () => {
  const recipient = 'secret.person@example.ro';

  /** A mail server that refuses at one step, quoting what it likes. */
  async function refusingServer(step: string, answer: string) {
    const server = createServer((socket) => {
      let isBody = false;
      socket.on('error', () => {});
      socket.write(step === 'GREETING' ? `${answer}\r\n` : '220 fake\r\n');
      socket.on('data', (chunk) => {
        for (const line of String(chunk).split('\r\n').filter(Boolean)) {
          if (isBody) {
            if (line !== '.') continue;
            isBody = false;
            socket.write(step === 'END' ? `${answer}\r\n` : '250 ok\r\n');
            continue;
          }
          const command = line.slice(0, 4).toUpperCase();
          if (command === step) socket.write(`${answer}\r\n`);
          else if (command === 'EHLO') socket.write('250-fake\r\n250 AUTH PLAIN\r\n');
          else if (command === 'DATA') {
            isBody = true;
            socket.write('354 go on\r\n');
          } else socket.write('250 ok\r\n');
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return { port: (server.address() as AddressInfo).port, close: () => server.close() };
  }

  async function logOfSending(port: number, login = ''): Promise<{ logged: string; line: { err: object } }> {
    let logged = '';
    const stream = new Writable({
      write(chunk, _encoding, done) {
        logged += chunk;
        done();
      },
    });
    const redis = new Redis(TEST_REDIS_URL);
    const mailer = createSmtpMailer(`smtp://${login}127.0.0.1:${port}?ignoreTLS=true`, 'app@example.ro');
    const config = loadConfig({
      NODE_ENV: 'test', APP_URL: 'http://localhost:5173', DATABASE_URL: TEST_DATABASE_URL, REDIS_URL: TEST_REDIS_URL,
      SMTP_URL: 'smtp://unused', UPLOADS_DIR: t.uploadsDir, PRIVATE_DIR: t.privateDir,
    });
    const app = await buildApp({ config, db: t.db, redis, mailer, logger: { level: 'error', stream } });
    app.background.run('email', () => mailer.send({ to: recipient, subject: 'Hello', text: 'Hello', html: 'Hello' }));
    await app.background.idle();
    await app.close();
    redis.disconnect();
    return { logged, line: JSON.parse(logged.trim()) };
  }

  it.each([
    ['RCPT', '550 5.1.1 <secret.person@example.ro> unknown user', { code: 'EENVELOPE', responseCode: 550, status: '5.1.1', command: 'RCPT TO' }],
    ['RCPT', '550 no mailbox for secret.person', { code: 'EENVELOPE', responseCode: 550 }],
    ['MAIL', '451 4.7.1 try later, secret.person@example.ro', { code: 'EENVELOPE', responseCode: 451, status: '4.7.1' }],
    ['END', '554 message to secret.person@example.ro rejected', { code: 'EMESSAGE', responseCode: 554, command: 'DATA' }],
    ['AUTH', '535 bad login secret.person', { code: 'EAUTH', responseCode: 535 }],
    ['GREETING', '421 not now, secret.person', { responseCode: 421 }],
  ] as const)('say what went wrong at %s, not for whom: %s', async (step, answer, expected) => {
    const server = await refusingServer(step, answer);
    const { logged, line } = await logOfSending(server.port, step === 'AUTH' ? 'user:password@' : '');
    server.close();
    expect(logged).not.toContain('secret.person');
    expect(line.err).toMatchObject(expected);
  });

  it('still say when the mail server cannot be reached', async () => {
    const { line } = await logOfSending(1);
    expect(line.err).toMatchObject({ code: 'ESOCKET', reason: 'ECONNREFUSED', command: 'CONN' });
  });
});

describe('photos', () => {
  const upload = (content: Buffer) => ({ file: async () => ({ toBuffer: async () => content }) }) as never;

  it('are decoded one at a time, also after one that is broken', async () => {
    const good = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#478' } }).jpeg().toBuffer();
    const prototype = (sharp as unknown as { prototype: { toBuffer(): Promise<Buffer> } }).prototype;
    const real = prototype.toBuffer;
    let running = 0;
    let most = 0;
    vi.spyOn(prototype, 'toBuffer').mockImplementation(async function (this: unknown) {
      most = Math.max(most, ++running);
      try {
        await new Promise((resolve) => setTimeout(resolve, 20));
        return await real.call(this as never);
      } finally {
        running--;
      }
    });
    const store = new ImageStore(t.uploadsDir);
    const files = [good, Buffer.from('not an image'), good, good, good];
    const results = await Promise.allSettled(files.map((content) => store.saveUpload('avatars', upload(content))));
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected', 'fulfilled', 'fulfilled', 'fulfilled']);
    expect(most).toBe(1);
  });

  it('of 50 megapixels still work', { timeout: 30_000 }, async () => {
    const photo = await sharp({ create: { width: 8160, height: 6144, channels: 3, background: '#478' } }).jpeg().toBuffer();
    expect(await new ImageStore(t.uploadsDir).saveUpload('clubs', upload(photo))).toMatch(/\.webp$/);
  });
});
