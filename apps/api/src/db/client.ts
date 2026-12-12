import { drizzle } from 'drizzle-orm/mysql2';
import mysql from 'mysql2/promise';
import * as schema from './schema.ts';

export function createDb(url: string) {
  const pool = mysql.createPool({ uri: url, timezone: 'Z', connectionLimit: 10 });
  return { db: drizzle(pool, { schema, mode: 'default' }), close: () => pool.end() };
}

export type Db = ReturnType<typeof createDb>['db'];
export type Transaction = Parameters<Parameters<Db['transaction']>[0]>[0];

export const isDuplicateKeyError = (error: unknown) => hasMysqlCode(error, 'ER_DUP_ENTRY');

/** Runs a transaction again when MySQL cancelled it because of others running at the same moment. */
export async function transactionWithRetry<T>(db: Db, run: (tx: Transaction) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.transaction(run);
    } catch (error) {
      if (attempt === 5 || !hasMysqlCode(error, 'ER_LOCK_DEADLOCK')) throw error;
    }
  }
}

function hasMysqlCode(error: unknown, code: string): boolean {
  for (let current = error; current instanceof Error; current = current.cause) {
    if ('code' in current && current.code === code) return true;
  }
  return false;
}
