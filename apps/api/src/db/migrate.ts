import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { logCrashesSafely } from '../lib/log-errors.ts';
import { createDb } from './client.ts';

export async function runMigrations(databaseUrl: string): Promise<void> {
  const { db, close } = createDb(databaseUrl);
  try {
    await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
  } finally {
    await close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { loadConfig } = await import('../config.ts');
  const { DATABASE_URL } = loadConfig();
  logCrashesSafely();
  await runMigrations(DATABASE_URL);
  console.log('Database is up to date.');
}
