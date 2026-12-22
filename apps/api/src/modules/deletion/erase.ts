import { and, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import type { Db, Transaction } from '../../db/client.ts';
import {
  authTokens,
  billingDetails,
  blocks,
  bookingPlayers,
  bookings,
  favouriteClubs,
  friendships,
  messages,
  notifications,
  oauthIdentities,
  payments,
  playerProfiles,
  users,
  waitlistEntries,
} from '../../db/schema.ts';
import type { ImageStore } from '../../lib/images.ts';
import { placeholderEmail } from '../../lib/mailer.ts';

/*
 * Every table and column with personal data of a player is erased here or kept on purpose. A new
 * one goes here, or is added to what the last email says is kept.
 *
 * The row in `users` stays, emptied: deleting it would take bookings, other people's
 * conversations and the spots that decide what is owed with it.
 *
 * Match results stay as they are: they hold only ids, and the statistics and club rankings of the
 * other players are made of them. A deleted player has no name there and is not ranked.
 *
 * Kept, until `retention.ts` erases them: payments and refunds, requested invoices, reports, and
 * messages (which are only hidden). Matches played and room memberships stay: they say who played
 * and who the other one in a conversation was.
 */

/** Repeating it is safe, and catches what a request that was already running wrote afterwards. */
export async function eraseAccount(tx: Transaction, images: ImageStore, userId: string, hidesMessages: boolean): Promise<void> {
  const [user] = await tx.select().from(users).where(eq(users.id, userId)).for('update');
  if (!user) return;
  if (user.avatarFile) await images.remove('avatars', user.avatarFile);
  await tx
    .update(users)
    .set({
      status: 'deleted',
      email: placeholderEmail(userId),
      passwordHash: null,
      firstName: '',
      lastName: '',
      avatarFile: null,
    })
    .where(eq(users.id, userId));

  await tx.delete(playerProfiles).where(eq(playerProfiles.userId, userId));
  await tx.delete(billingDetails).where(eq(billingDetails.userId, userId));
  await tx.delete(favouriteClubs).where(eq(favouriteClubs.userId, userId));
  await tx.delete(waitlistEntries).where(eq(waitlistEntries.userId, userId));
  await tx.delete(notifications).where(eq(notifications.userId, userId));
  await tx.delete(authTokens).where(eq(authTokens.userId, userId));
  await tx.delete(oauthIdentities).where(eq(oauthIdentities.userId, userId));
  await tx.delete(friendships).where(or(eq(friendships.requesterId, userId), eq(friendships.addresseeId, userId)));
  await tx.delete(blocks).where(or(eq(blocks.blockerId, userId), eq(blocks.blockedId, userId)));

  const organised = (await tx.select({ id: bookings.id }).from(bookings).where(eq(bookings.organiserId, userId))).map((row) => row.id);
  if (organised.length > 0) {
    await tx.update(bookings).set({ inviteToken: null }).where(inArray(bookings.id, organised));
    // Names of guests, which this player typed.
    await tx
      .update(bookingPlayers)
      .set({ guestName: '' })
      .where(and(inArray(bookingPlayers.bookingId, organised), isNull(bookingPlayers.userId), isNotNull(bookingPlayers.guestName)));
  }
  // Details for an invoice of a payment that never happened.
  await tx
    .update(payments)
    .set({ buyer: null, invoiceToldBuyer: null })
    .where(and(eq(payments.payerId, userId), inArray(payments.status, ['expired', 'failed'])));
  if (hidesMessages) {
    await tx
      .update(messages)
      .set({ hiddenAt: new Date() })
      .where(and(eq(messages.senderId, userId), isNull(messages.event), isNull(messages.hiddenAt)));
  }
}

/** Their name inside other people's notifications. Outside the transaction: it reads the whole table. */
export async function eraseNameFromNotifications(db: Db, userId: string): Promise<void> {
  const data = notifications.data;
  await db
    .update(notifications)
    .set({ data: sql`json_set(${data}, '$.actor.name', '')` })
    .where(
      and(
        sql`json_unquote(json_extract(${data}, '$.actor.id')) = ${userId}`,
        sql`json_unquote(json_extract(${data}, '$.actor.name')) <> ''`,
      ),
    );
}
