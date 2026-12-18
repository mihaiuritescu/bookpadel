import { Redis } from 'ioredis';
import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { createDb } from './db/client.ts';
import { logCrashesSafely } from './lib/log-errors.ts';
import { createSmtpMailer } from './lib/mailer.ts';

const config = loadConfig();
const { db, close: closeDb } = createDb(config.DATABASE_URL);
const redis = new Redis(config.REDIS_URL);
const mailer = createSmtpMailer(config.SMTP_URL, config.MAIL_FROM);

const app = await buildApp({ config, db, redis, mailer });
logCrashesSafely();
redis.on('error', (error) => app.log.error({ err: error }, 'Redis connection problem'));

// Ends holds, collects what is due, sends refunds and reminders, asks clubs for invoices, finishes deleting accounts and tells players that a court is free.
const PAYMENT_CHECK_MS = 15_000;
const paymentTimer = setInterval(() => {
  app.background.run('payment check', () => app.payments.tick());
  app.background.run('invoice check', () => app.invoices.tick());
  app.background.run('deletion check', () => app.deletion.tick());
  app.background.run('retention check', () => app.retention.tick());
  app.background.run('unused accounts check', () => app.unusedAccounts.tick());
  app.background.run('result check', () => app.results.tick());
  app.background.run('waiting list check', () => app.waitlist.tick());
}, PAYMENT_CHECK_MS);

async function shutdown() {
  clearInterval(paymentTimer);
  // Closing the app finishes open requests and background work, which still need these.
  await app.close();
  await closeDb();
  redis.disconnect();
  process.exit(0);
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void shutdown());

await app.listen({ host: config.HOST, port: config.PORT });
