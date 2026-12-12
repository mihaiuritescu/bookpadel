import { eq } from 'drizzle-orm';
import { bookings, clubs, courts, users } from '../../db/schema.ts';
import type { Db } from '../../db/client.ts';
import type { BookingMailData } from '../../lib/booking-emails.ts';
import { fullName } from '../social/players.ts';
import { isFreeToCancel } from './time.ts';

/** What every email about a player's booking says. */
export async function loadMailData(db: Db, bookingId: string): Promise<BookingMailData | null> {
  const [row] = await db
    .select({ booking: bookings, club: clubs, court: courts, organiser: users })
    .from(bookings)
    .innerJoin(clubs, eq(clubs.id, bookings.clubId))
    .innerJoin(courts, eq(courts.id, bookings.courtId))
    .innerJoin(users, eq(users.id, bookings.organiserId))
    .where(eq(bookings.id, bookingId));
  if (!row) return null;
  const { booking, club, court, organiser } = row;
  return {
    club: club.name,
    address: `${club.address}, ${club.city}`,
    court: court.name,
    player: fullName(organiser),
    startsAt: booking.startsAt,
    endsAt: booking.endsAt,
    timezone: club.timezone,
    price: booking.price,
    freeCancelUntil: booking.freeCancelUntil,
    reason: booking.cancelReason,
    paymentMode: booking.paymentMode,
    isRefunded: booking.cancelledBy === 'club' || isFreeToCancel(booking, booking.cancelledAt ?? new Date()),
  };
}
