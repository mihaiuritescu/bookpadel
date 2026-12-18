import { Redis } from 'ioredis';
import { buildApp } from '../app.ts';
import { loadConfig } from '../config.ts';
import { createDb } from '../db/client.ts';
import { createSmtpMailer } from '../lib/mailer.ts';

// After restoring a backup, for every "Account deleted" in the log since it was made.
const [userId, time, flag] = process.argv.slice(2);
const at = new Date(time ?? '');
if (!userId || Number.isNaN(at.getTime()) || at > new Date() || (flag !== undefined && flag !== '--hide-messages')) {
  console.error('Usage: npm run account:delete-again -w @bookpadel/api -- <user id> <time, as 2026-12-18T10:15:00Z> [--hide-messages]');
  process.exit(2);
}

const config = loadConfig();
const { db, close } = createDb(config.DATABASE_URL);
const redis = new Redis(config.REDIS_URL);
const app = await buildApp({ config, db, redis, mailer: createSmtpMailer(config.SMTP_URL, config.MAIL_FROM), logger: false });
try {
  const done = await app.deletion.deleteAgain(userId, at, flag === '--hide-messages');
  console.log(done ? 'Deleted again.' : 'Nothing to do: there is no such account, or it is deleted already.');
} finally {
  await app.close();
  await close();
  redis.disconnect();
}
