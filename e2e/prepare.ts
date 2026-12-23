import { createConnection } from 'mysql2/promise';

const DEMO_PLAYERS = ['ana', 'stefan', 'ioana', 'vlad'].map((name) => `${name}@bookpadel.local`);

/**
 * Runs once before the browser tests. A run that was stopped half way leaves bookings of the shared demo
 * players behind, and those take courts the next run needs. They are cancelled here, so every run starts
 * with the same free courts. Only bookings without a note count: the demo matches and desk bookings the
 * seed makes are marked with one, and so is anything a person put in by hand with a note.
 */
export default async function prepare() {
  const url = process.env.E2E_DATABASE_URL ?? 'mysql://bookpadel:bookpadel@mysql:3306/bookpadel';
  const connection = await createConnection(url);
  try {
    const [cancelled] = await connection.query<any>(
      `UPDATE bookings SET status = 'cancelled', cancelled_at = NOW()
       WHERE status IN ('confirmed', 'pending') AND starts_at > NOW() AND note IS NULL
         AND organiser_id IN (SELECT id FROM users WHERE email IN (?))`,
      [DEMO_PLAYERS],
    );
    // Cancelled and expired bookings no longer hold the courts' time slots.
    await connection.query(`DELETE s FROM booking_slots s JOIN bookings b ON b.id = s.booking_id WHERE b.status IN ('cancelled', 'expired')`);
    if (cancelled.affectedRows > 0) console.log(`Prepare: cancelled ${cancelled.affectedRows} bookings left by an earlier run.`);
  } finally {
    await connection.end();
  }
}
