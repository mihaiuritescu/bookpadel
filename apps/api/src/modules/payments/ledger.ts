import { inArray, ne, and, eq, sum } from 'drizzle-orm';
import type { Db, Transaction } from '../../db/client.ts';
import { payments, refunds } from '../../db/schema.ts';

export interface Ledger {
  /** Received and not given back. */
  paid: number;
  refunded: number;
  /** Owed back, but it did not reach the card. */
  refundFailed: number;
  /** What the club gave back in its own Stripe dashboard, which lowers the price. Included above. */
  lowered: number;
}

/**
 * The money of many bookings at once. A refund counts from the moment it is
 * decided, whether or not Stripe has sent it yet or could: that money is no longer the club's.
 */
export async function loadLedgers(db: Db | Transaction, bookingIds: string[]): Promise<Map<string, Ledger>> {
  const ledgers = new Map<string, Ledger>(bookingIds.map((id) => [id, { paid: 0, refunded: 0, refundFailed: 0, lowered: 0 }]));
  if (bookingIds.length === 0) return ledgers;
  const received = await db
    .select({ bookingId: payments.bookingId, total: sum(payments.amount).mapWith(Number) })
    .from(payments)
    .where(and(inArray(payments.bookingId, bookingIds), eq(payments.status, 'paid')))
    .groupBy(payments.bookingId);
  for (const row of received) ledgers.get(row.bookingId)!.paid = row.total;
  const returned = await db
    .select({
      bookingId: payments.bookingId,
      status: refunds.status,
      byClub: refunds.byClub,
      total: sum(refunds.amount).mapWith(Number),
    })
    .from(refunds)
    .innerJoin(payments, eq(payments.id, refunds.paymentId))
    .where(and(inArray(payments.bookingId, bookingIds), ne(payments.status, 'failed')))
    .groupBy(payments.bookingId, refunds.status, refunds.byClub);
  for (const row of returned) {
    const ledger = ledgers.get(row.bookingId)!;
    ledger[row.status === 'failed' ? 'refundFailed' : 'refunded'] += row.total;
    ledger.paid -= row.total;
    if (row.byClub) ledger.lowered += row.total;
  }
  return ledgers;
}

/** A refund the club made in its dashboard lowers what was paid and the price alike: nobody owes it. */
export const outstanding = (price: number | null, ledger: Ledger) => Math.max(0, (price ?? 0) - ledger.lowered - ledger.paid);

export async function loadLedger(db: Db | Transaction, bookingId: string): Promise<Ledger> {
  return (await loadLedgers(db, [bookingId])).get(bookingId)!;
}
