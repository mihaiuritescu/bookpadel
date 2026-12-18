import { formatTime, toLocal } from '@bookpadel/shared';
import { eq, inArray } from 'drizzle-orm';
import type { Config } from '../../config.ts';
import type { Db } from '../../db/client.ts';
import { bookings, clubs, deletedIdentities } from '../../db/schema.ts';
import { settlementMail, type SettlementNews } from '../../lib/deletion-emails.ts';
import type { Mailer } from '../../lib/mailer.ts';
import { fullName } from '../social/players.ts';

/*
 * The only way to what is kept of deleted players' identity. It is used to settle money that is
 * owed one way or the other, and for nothing that is shown in matches, chats or lists.
 */

/** Names of deleted players, for clubs that have to return or collect money. */
export async function keptNames(db: Db, userIds: readonly string[]): Promise<Map<string, string>> {
  const rows = await db.select().from(deletedIdentities).where(inArray(deletedIdentities.userId, [...userIds, '']));
  return new Map(rows.map((row) => [row.userId, fullName(row)]));
}

/** An email about money that was still moving when they deleted their account. */
export async function tellDeletedPlayer(
  { db, mailer, config }: { db: Db; mailer: Mailer; config: Config },
  userId: string,
  bookingId: string,
  amount: number,
  news: SettlementNews,
): Promise<void> {
  const [kept] = await db.select().from(deletedIdentities).where(eq(deletedIdentities.userId, userId));
  const [place] = await db
    .select({ booking: bookings, club: clubs })
    .from(bookings)
    .innerJoin(clubs, eq(clubs.id, bookings.clubId))
    .where(eq(bookings.id, bookingId));
  if (!kept || !place) return;
  const { booking, club } = place;
  const { date, minute } = toLocal(booking.startsAt, club.timezone);
  const about = {
    club: club.name,
    phone: club.phone,
    amount: `${new Intl.NumberFormat(kept.locale === 'ro' ? 'ro-RO' : 'en-GB').format(amount / 100)} lei`,
    when: `${date.split('-').reverse().join('.')}, ${formatTime(minute)}`,
  };
  await mailer.send({ to: kept.email, ...settlementMail(kept.locale, kept.firstName, config.APP_URL, news, about) });
}
