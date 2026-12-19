import { createConnection, type Connection } from 'mysql2/promise';

/** The addresses `newEmail()` in helpers.ts makes. Nothing else is ever deleted. */
const TEST_EMAIL = '^e2e-[0-9]+-[a-z0-9]{5}@example\\.ro$';

/**
 * Runs once after all the browser tests: deletes the accounts the tests registered, and everything that
 * belongs to them (clubs, courts, bookings, chats...), so the app you click around in is not left with
 * hundreds of test players and clubs. Follows the foreign keys from the accounts down to what depends on
 * them, children first, so it needs no list of tables. Demo accounts and what only they own stay.
 * To keep a test club, change its owner's address: it then no longer matches.
 */
export default async function cleanup() {
  const url = process.env.E2E_DATABASE_URL ?? 'mysql://bookpadel:bookpadel@mysql:3306/bookpadel';
  const connection = await createConnection(url);
  try {
    const [users] = await connection.query<any[]>('SELECT id FROM users WHERE email REGEXP ?', [TEST_EMAIL]);
    const [pending] = await connection.query<any>('DELETE FROM pending_registrations WHERE email REGEXP ?', [TEST_EMAIL]);
    const removed = new Map<string, number>();
    await purge(connection, 'users', 'id', users.map((row) => row.id), new Set(), removed);
    const total = [...removed.values()].reduce((sum, n) => sum + n, 0);
    console.log(`Cleanup: ${users.length} test accounts, ${total} rows in ${removed.size} tables, ${pending.affectedRows} unfinished registrations.`);
  } finally {
    await connection.end();
  }
}

/** Deletes the rows of `table` whose `column` is one of `values`, after everything that points at them. */
async function purge(db: Connection, table: string, column: string, values: unknown[], seen: Set<string>, removed: Map<string, number>) {
  const fresh = values.filter((value) => !seen.has(`${table}.${column}.${value}`));
  fresh.forEach((value) => seen.add(`${table}.${column}.${value}`));
  for (let i = 0; i < fresh.length; i += 500) {
    const chunk = fresh.slice(i, i + 500);
    const [references] = await db.query<any[]>(
      `SELECT TABLE_NAME child, COLUMN_NAME childColumn, REFERENCED_COLUMN_NAME parentColumn
       FROM information_schema.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME = ?`,
      [table],
    );
    for (const { child, childColumn, parentColumn } of references) {
      const [rows] = await db.query<any[]>(`SELECT DISTINCT \`${parentColumn}\` v FROM \`${table}\` WHERE \`${column}\` IN (?)`, [chunk]);
      if (rows.length > 0) await purge(db, child, childColumn, rows.map((row) => row.v), seen, removed);
    }
    const [result] = await db.query<any>(`DELETE FROM \`${table}\` WHERE \`${column}\` IN (?)`, [chunk]);
    removed.set(table, (removed.get(table) ?? 0) + result.affectedRows);
  }
}
