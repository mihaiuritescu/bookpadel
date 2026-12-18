import { createHash } from 'node:crypto';
import { MIN_ONLINE_AMOUNT, type DeletionMatch, type DeletionPlan } from '@bookpadel/shared';
import { and, asc, eq, gt, inArray, ne, or } from 'drizzle-orm';
import type { Db, Transaction } from '../../db/client.ts';
import { bookingPlayers, bookings, clubs, payments, refunds } from '../../db/schema.ts';
import { groupBy } from '../../lib/group-by.ts';
import { bookingTime, isFreeToCancel, type BookingRow } from '../bookings/time.ts';
import { loadLedgers, outstanding } from '../payments/ledger.ts';

/**
 * Says what cancelling, leaving and collecting will do, without doing it. The rules themselves
 * are in `cancelAsPlayer`, `playerLeaves` and `collect`: a test compares the two.
 */
export async function planDeletion(db: Db | Transaction, userId: string, at: Date): Promise<DeletionPlan> {
  const organised = await db
    .select({ booking: bookings, club: clubs })
    .from(bookings)
    .innerJoin(clubs, eq(clubs.id, bookings.clubId))
    .where(
      and(
        eq(bookings.organiserId, userId),
        or(
          // Not one that waits for its first payment: the court is just given back, and nothing was taken.
          and(eq(bookings.status, 'confirmed'), gt(bookings.startsAt, at)),
          inArray(bookings.paymentState, ['open', 'overdue']),
        ),
      ),
    )
    .orderBy(asc(bookings.startsAt), asc(bookings.id));
  const joined = await db
    .select({ booking: bookings, club: clubs, paymentId: bookingPlayers.paymentId })
    .from(bookingPlayers)
    .innerJoin(bookings, eq(bookings.id, bookingPlayers.bookingId))
    .innerJoin(clubs, eq(clubs.id, bookings.clubId))
    .where(
      and(
        eq(bookingPlayers.userId, userId),
        eq(bookingPlayers.status, 'joined'),
        ne(bookings.organiserId, userId),
        eq(bookings.status, 'confirmed'),
        gt(bookings.startsAt, at),
      ),
    )
    .orderBy(asc(bookings.startsAt), asc(bookings.id));

  const ids = [...organised, ...joined].map(({ booking }) => booking.id);
  const ledgers = await loadLedgers(db, ids);
  const paid = await db
    .select()
    .from(payments)
    .where(and(inArray(payments.bookingId, [...ids, '']), eq(payments.payerId, userId), eq(payments.status, 'paid')));
  const back = groupBy(
    await db.select().from(refunds).where(inArray(refunds.paymentId, [...paid.map((payment) => payment.id), ''])),
    (refund) => refund.paymentId,
  );
  const leftOf = (payment: (typeof paid)[number]) =>
    Math.max(0, payment.amount - (back.get(payment.id) ?? []).reduce((total, refund) => total + refund.amount, 0));
  const owedFor = (booking: BookingRow) => outstanding(booking.price, ledgers.get(booking.id)!);
  const matchOf = (booking: BookingRow, club: typeof clubs.$inferSelect): DeletionMatch => {
    const { id, date, start } = bookingTime(booking, club.timezone);
    return { id, date, start, clubName: club.name };
  };

  const cancels: DeletionPlan['cancels'] = [];
  const owed: DeletionPlan['owed'] = [];
  for (const { booking, club } of organised) {
    const match = matchOf(booking, club);
    const isCancelled = booking.status === 'confirmed' && booking.startsAt > at;
    if (isCancelled) {
      const isFree = isFreeToCancel(booking, at);
      const mine = paid.filter((payment) => payment.bookingId === booking.id).reduce((total, payment) => total + leftOf(payment), 0);
      const missing = !isFree && booking.paymentState === 'open' ? owedFor(booking) : 0;
      cancels.push({
        ...match,
        refund: isFree ? mine : 0,
        charge: missing >= MIN_ONLINE_AMOUNT ? missing : 0,
        keepsPayment: !isFree && mine > 0,
      });
    }
    const isOwed = booking.paymentState === 'overdue' || (booking.paymentState === 'open' && !isCancelled);
    if (isOwed && owedFor(booking) >= MIN_ONLINE_AMOUNT) owed.push({ ...match, amount: owedFor(booking) });
  }

  const leaves = joined.map(({ booking, club, paymentId }): DeletionPlan['leaves'][number] => {
    const payment = paid.find((item) => item.id === paymentId);
    const isReturned = booking.paymentState === 'open' && booking.paymentDueAt! > at;
    return {
      ...matchOf(booking, club),
      refund: payment && isReturned ? leftOf(payment) : 0,
      keepsPayment: !!payment && !isReturned,
    };
  });

  const version = createHash('sha256').update(JSON.stringify([cancels, leaves, owed])).digest('hex').slice(0, 16);
  return { version, cancels, leaves, owed };
}
