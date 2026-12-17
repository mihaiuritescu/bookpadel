import { execFile } from 'node:child_process';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { Redis } from 'ioredis';
import Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { TEST_DATABASE_URL, TEST_REDIS_URL } from './env.ts';
import { createTestApp, type TestApp } from './helpers.ts';

const SECRET = 'SECRET-VALUE';
/** A value can look like a line of a stack trace. */
const FORGED = `${SECRET}\n    at ${SECRET} (/app/apps/api/src/forged.ts:1:1)`;
const ID = '01a27cab-bcb5-7da7-915f-78285fb9b1eb';

class NeverSeenError extends Error {
  readonly details = { note: SECRET };
  readonly value = SECRET;
}

let t: TestApp;
let redis: Redis;
let app: FastifyInstance;
let lines: string[] = [];
let failure: () => unknown;

beforeAll(async () => {
  t = await createTestApp();
  redis = new Redis(TEST_REDIS_URL);
  const config = loadConfig({
    NODE_ENV: 'test', APP_URL: 'http://localhost:5173', DATABASE_URL: TEST_DATABASE_URL, REDIS_URL: TEST_REDIS_URL,
    SMTP_URL: 'smtp://unused', UPLOADS_DIR: t.uploadsDir, PRIVATE_DIR: t.privateDir, ANAF_PUBLIC_URL: 'http://127.0.0.1:9',
  });
  const stream = new Writable({
    write(chunk, _encoding, done) {
      lines.push(String(chunk));
      done();
    },
  });
  app = await buildApp({ config, db: t.db, redis, mailer: { send: async () => {} }, logger: { level: 'trace', stream } });
  app.get('/fails', async () => {
    await failure();
  });
  app.get('/sent-twice/:token', (_request, reply) => {
    reply.send({});
    reply.send({});
  });
  await app.register(async (scope) => {
    // Fastify then logs with the error's message as the log's message.
    scope.setErrorHandler((error) => {
      throw error;
    });
    scope.get('/fails-in-handler', async () => {
      throw new Error(FORGED);
    });
  });
});

afterAll(async () => {
  await app.close();
  redis.disconnect();
  await t.close();
});

async function logOf(work: () => unknown) {
  lines = [];
  await work();
  await app.background.idle();
  const text = lines.join('');
  return { text, entries: lines.map((line) => JSON.parse(line)) };
}

const thrown = (error: unknown) => () => {
  throw error;
};

describe('a logged error', () => {
  it.each([
    ['a failed query', () => t.db.execute(sql`select * from no_such_table where a = ${FORGED}`), { code: 'ER_NO_SUCH_TABLE', query: expect.stringContaining('?') }],
    ['a wrapped failed query', async () => {
      await t.db.execute(sql`select * from no_such_table where a = ${FORGED}`).catch((cause: unknown) => {
        throw new Error(FORGED, { cause });
      });
    }, { code: 'ER_NO_SUCH_TABLE' }],
    ['a refused Redis command', async () => {
      await redis.set('logging-test', 'text');
      await redis.lpush('logging-test', SECRET);
    }, { code: 'WRONGTYPE', command: 'lpush' }],
    ['an unknown Redis command', () => redis.call('nosuchcommand', SECRET), { code: 'ERR', command: 'nosuchcommand' }],
    ['a stored value that does not parse', () => JSON.parse(`${SECRET} {`), { type: 'SyntaxError' }],
    ['a refusal from Stripe', thrown(new Stripe.errors.StripeInvalidRequestError({
      type: 'invalid_request_error', message: FORGED, code: 'resource_missing', param: 'customer', statusCode: 400, requestId: 'req_Test123',
    })), { type: 'StripeInvalidRequestError', code: 'resource_missing', statusCode: 400, requestId: 'req_Test123' }],
    ['a Stripe error with the payment attached', thrown(new Stripe.errors.StripeCardError({
      type: 'card_error', message: 'Declined', code: 'card_declined', decline_code: 'do_not_honor',
      payment_intent: { id: 'pi_1', description: SECRET } as never,
    })), { code: 'card_declined', declineCode: 'do_not_honor' }],
    ['a missing Stripe permission', thrown(new Stripe.errors.StripePermissionError({
      type: 'invalid_request_error', statusCode: 403,
      message: `The key rk_test_${SECRET} may not do this. Having 'rak_payment_intent_write' would allow it.`,
    })), { statusCode: 403, permissions: ['rak_payment_intent_write'] }],
    ['no connection to Stripe', thrown(new Stripe.errors.StripeConnectionError({
      type: 'api_error', message: FORGED, detail: Object.assign(new Error(FORGED), { code: 'ECONNREFUSED' }) as never,
    })), { type: 'StripeConnectionError', code: 'ECONNREFUSED' }],
    ['several errors in one', () => Promise.any([t.db.execute(sql`select * from no_such_table where a = ${SECRET}`)]), { type: 'AggregateError', code: 'ER_NO_SUCH_TABLE' }],
    ['an error in another field', async () => {
      await t.db.execute(sql`select * from no_such_table where a = ${SECRET}`).catch((original: unknown) => {
        throw Object.assign(new Error('Could not save'), { original });
      });
    }, { type: 'Error' }],
    ['a kind never seen before', thrown(new NeverSeenError(FORGED)), { type: 'NeverSeenError' }],
    ['codes that are not codes', thrown(Object.assign(new Error('Failed'), {
      code: `${SECRET} here`, status: `${SECRET}@example.ro`, requestId: SECRET, query: SECRET, name: SECRET,
    })), { type: 'Error' }],
    ['a message changed afterwards', thrown(Object.assign(new Error(FORGED), { message: 'changed' })), { type: 'Error' }],
    ['a message shortened afterwards', thrown(Object.assign(new Error(FORGED), { message: '' })), { type: 'Error' }],
    ['something that only looks like a failed query', thrown(Object.assign(new Error('Failed'), {
      query: SECRET, params: [], command: { name: SECRET, args: [] },
    })), { type: 'Error' }],
    ['something thrown that is no error', thrown({ message: SECRET, payment: SECRET }), { type: 'object' }],
    ['a thrown text', thrown(SECRET), { type: 'string' }],
  ])('keeps only what is known to be safe of %s', async (_name, fail, expected) => {
    failure = fail;
    for (const run of [
      () => app.inject({ url: '/fails' }),
      () => app.background.run('failing', async () => void (await fail())),
    ]) {
      const { text, entries } = await logOf(run);
      expect(text).not.toContain(SECRET);
      expect(entries.find((entry) => entry.err)?.err).toMatchObject(expected);
    }
  });

  it('still says where it happened', async () => {
    failure = thrown(new Error(FORGED));
    const { entries } = await logOf(() => app.inject({ url: '/fails' }));
    expect(entries.find((entry) => entry.err).err.stack).toContain('logging.test.ts');
  });

  it('says where it happened also when the message is in the name', async () => {
    failure = thrown(new Error('E'));
    const { entries } = await logOf(() => app.inject({ url: '/fails' }));
    expect(entries.find((entry) => entry.err).err.stack).toContain('logging.test.ts');
  });

  it.each([
    ['as the only argument', () => app.log.error(new Error(FORGED))],
    ['without a message', () => app.log.error({ err: new Error(FORGED) })],
    ['with its own message as the message', () => app.log.error({ err: new Error(FORGED) }, FORGED)],
    ['under another name', () => app.log.error({ error: new NeverSeenError(FORGED) }, 'Failed')],
    ['after a text', () => app.log.error('Failed: %s', new Error(FORGED))],
    ['in a child log', () => app.log.child({ part: 'test' }).warn({ err: new Error(FORGED) })],
    ['by Fastify itself', () => app.inject({ url: '/fails-in-handler' })],
  ])('keeps its message out when logged %s', async (_name, log) => {
    const { text, entries } = await logOf(log);
    expect(entries.length).toBeGreaterThan(0);
    expect(text).not.toContain(SECRET);
  });
});

describe('a logged request', () => {
  it.each([
    ['GET', `/api/invite-links/${SECRET}`, '/api/invite-links/:token'],
    ['POST', `/api/invite-links/${SECRET}/join`, '/api/invite-links/:token/join'],
    ['GET', `/join/${SECRET}`, '(no route)'],
    ['GET', `/api/players?q=${SECRET}`, '/api/players'],
    ['GET', `/api/billing/companies/${SECRET}`, '/api/billing/companies/:cui'],
    ['GET', `/api/simulated-payments/sim_${SECRET}`, '/api/simulated-payments/:id'],
    ['GET', `/api/uploads/avatars/${SECRET}`, '/api/uploads/*'],
    ['GET', `/api/players/${SECRET}`, '/api/players/:id'],
    ['GET', `/api/players/${ID}?x=${SECRET}`, `/api/players/${ID}`],
  ] as const)('says the route, not the values: %s %s', async (method, url, logged) => {
    const { text, entries } = await logOf(() => app.inject({ method, url, headers: { 'accept-version': SECRET } }));
    expect(text).not.toContain(SECRET);
    expect(entries.find((entry) => entry.req)?.req).toMatchObject({ method, url: logged });
  });

  it('says nothing more when a route answers twice', async () => {
    const { text } = await logOf(() => app.inject({ url: `/sent-twice/${SECRET}` }));
    expect(text).not.toContain(SECRET);
  });
});

describe('a crash', () => {
  it.each([
    ['an exception', 'setTimeout(() => { throw error; })'],
    ['a rejected promise', 'void Promise.reject(error)'],
    ['a failed start', 'await Promise.reject(error)'],
  ])('after %s is logged in the same way', async (_name, crash) => {
    const script = `
      const { logCrashesSafely } = await import('./src/lib/log-errors.ts');
      logCrashesSafely();
      const error = Object.assign(new Error(['SECRET', 'VALUE'].join('-')), { code: 'E_TEST', params: [['SECRET', 'VALUE'].join('-')] });
      ${crash};
    `;
    const run = promisify(execFile)(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
    });
    const { code, stderr } = await run.then(
      () => ({ code: 0, stderr: '' }),
      (error: { code: number; stderr: string }) => error,
    );
    expect(code).toBe(1);
    expect(stderr).not.toContain(SECRET);
    expect(stderr).toContain('E_TEST');
  });
});
