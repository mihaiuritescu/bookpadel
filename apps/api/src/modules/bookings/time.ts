import { toLocal, type BookingTime } from '@bookpadel/shared';
import type { bookings } from '../../db/schema.ts';

export type BookingRow = typeof bookings.$inferSelect;

export function bookingTime(booking: BookingRow, timezone: string): BookingTime {
  const { date, minute } = toLocal(booking.startsAt, timezone);
  return {
    id: booking.id,
    status: booking.status,
    startsAt: booking.startsAt.toISOString(),
    date,
    start: minute,
    duration: (booking.endsAt.getTime() - booking.startsAt.getTime()) / 60_000,
    price: booking.price,
  };
}

/** Up to the deadline that was shown when booking, cancelling returns the money. */
export const isFreeToCancel = (booking: Pick<BookingRow, 'freeCancelUntil'>, at: Date) =>
  booking.freeCancelUntil !== null && at <= booking.freeCancelUntil;
