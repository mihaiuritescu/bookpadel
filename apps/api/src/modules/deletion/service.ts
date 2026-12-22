import type { DeleteAccountInput, DeletionPlan } from '@bookpadel/shared';
import { and, asc, eq, gt, inArray, isNull, lte, ne, or } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Config } from '../../config.ts';
import { transactionWithRetry, type Db, type Transaction } from '../../db/client.ts';
import {
  accountDeletions,
  bookingPlayers,
  bookings,
  conversationMembers,
  deletedIdentities,
  friendships,
  payments,
  pendingRegistrations,
  users,
} from '../../db/schema.ts';
import { AppError, unauthenticated } from '../../errors.ts';
import type { BackgroundTasks } from '../../lib/background.ts';
import { accountDeletedMail } from '../../lib/deletion-emails.ts';
import type { ImageStore } from '../../lib/images.ts';
import type { Mailer } from '../../lib/mailer.ts';
import { verifyPassword } from '../../lib/passwords.ts';
import type { Realtime } from '../../lib/realtime.ts';
import type { UserRow } from '../../plugins/session.ts';
import type { BookingService } from '../bookings/service.ts';
import type { MatchService } from '../matches/service.ts';
import type { PaymentService } from '../payments/service.ts';
import type { BarredAddresses } from './barred.ts';
import { eraseAccount, eraseNameFromNotifications } from './erase.ts';
import { planDeletion } from './plan.ts';
import { isUnused } from './unused.ts';

/** Someone used the account, or something is still going on, since it was warned. */
class StillInUse extends Error {}

const MINUTE_MS = 60_000;
/**
 * Longer than any request lasts. One that was running when the account was deleted can still
 * write something, so erasing is repeated after this.
 */
const REQUESTS_END_MS = 2 * MINUTE_MS;
/** While one check works on it, no other one or server does. */
const CLAIMED_MS = 3 * MINUTE_MS;
/** Saved cards wait until the money has settled. */
const SETTLING_MS = 10 * MINUTE_MS;
const MOST_WAIT_MINUTES = 24 * 60;
const BATCH = 20;

/**
 * Deleting happens in two parts. At once, in one transaction: nobody can log in and the
 * personal data is gone. Then, repeated until it worked: bookings are cancelled and matches
 * left by the normal rules, as of the moment of deleting, and saved cards are removed once
 * their money has settled. Deleting is never refused for money or bookings.
 */
export class AccountDeletion {
  private isTicking = false;

  constructor(
    private readonly db: Db,
    private readonly config: Config,
    private readonly mailer: Mailer,
    private readonly images: ImageStore,
    private readonly background: BackgroundTasks,
    private readonly realtime: Realtime,
    private readonly bookings: BookingService,
    private readonly matches: MatchService,
    private readonly payments: PaymentService,
    private readonly barredAddresses: BarredAddresses,
    private readonly log: FastifyBaseLogger,
  ) {}

  plan(userId: string): Promise<DeletionPlan> {
    return planDeletion(this.db, userId, new Date());
  }

  async delete(user: UserRow, { password, version, deleteMessages }: DeleteAccountInput): Promise<void> {
    if (!(await verifyPassword(user.passwordHash ?? undefined, password))) throw new AppError(400, 'wrong_password');
    await this.deleteConfirmed(user, 'active', deleteMessages, 'asked', async (tx, deletedAt) => {
      if ((await planDeletion(tx, user.id, deletedAt)).version !== version) throw new AppError(409, 'deletion_changed');
    });
  }

  /** Who cannot log in proved with the emailed link that it is them. */
  deleteSuspended(user: UserRow, version: string, deleteMessages: boolean): Promise<void> {
    return this.deleteConfirmed(user, 'suspended', deleteMessages, 'asked', async (tx, deletedAt) => {
      if ((await planDeletion(tx, user.id, deletedAt)).version !== version) throw new AppError(409, 'deletion_changed');
    });
  }

  /**
   * An account nobody used for 3 years, a month after the warning. Checked again under the lock:
   * a visit since then, or anything still going on, and it stays. Returns whether it was deleted.
   */
  async deleteUnused(userId: string, now = new Date()): Promise<boolean> {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId));
    if (user?.role !== 'player' || user.status !== 'active') return false;
    try {
      // Messages stay, as "deleted player", while someone in the conversation has an account.
      await this.deleteConfirmed(user, 'active', false, 'unused', async (tx, _deletedAt, current) => {
        if (!isUnused(current, now)) throw new StillInUse();
        const plan = await planDeletion(tx, userId, now);
        const [paying] = await tx
          .select({ id: payments.id })
          .from(payments)
          .where(and(eq(payments.payerId, userId), eq(payments.status, 'pending')))
          .limit(1);
        if (plan.cancels.length + plan.leaves.length + plan.owed.length > 0 || paying) throw new StillInUse();
      });
      return true;
    } catch (error) {
      if (error instanceof StillInUse) return false;
      throw error;
    }
  }

  /** After a restored backup: the same deletion, as of when it was, without telling anyone again. */
  async deleteAgain(userId: string, at: Date, hidesMessages: boolean): Promise<boolean> {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId));
    if (user?.role !== 'player' || user.status === 'deleted') return false;
    await transactionWithRetry(this.db, async (tx) => {
      const [current] = await tx.select().from(users).where(eq(users.id, userId)).for('update');
      if (current && current.status !== 'deleted') await this.remove(tx, current, at, hidesMessages);
    });
    this.background.run('account deleted again', () => this.advance(userId));
    return true;
  }

  private async deleteConfirmed(
    user: UserRow,
    status: 'active' | 'suspended',
    deleteMessages: boolean,
    reason: 'asked' | 'unused',
    verify: (tx: Transaction, deletedAt: Date, current: UserRow) => Promise<void>,
  ): Promise<void> {
    // First, so that what is confirmed is true: one of them may have been paid a moment ago, and
    // then the summary is different. When the provider cannot say, deleting goes on and closes them later.
    await this.payments
      .releasePayer(user.id)
      .catch((error: unknown) => this.log.warn({ err: error, userId: user.id }, 'Could not close payment pages before deleting'));
    const done = await transactionWithRetry(this.db, async (tx) => {
      // The lock comes first. Booking takes the same one, so none is made in between.
      const [current] = await tx.select().from(users).where(eq(users.id, user.id)).for('update');
      // Also when the password changed while this one was being checked.
      if (current?.status !== status || current.sessionEpoch !== user.sessionEpoch) throw unauthenticated();
      const deletedAt = new Date();
      await verify(tx, deletedAt, current);

      const friends = await tx
        .select()
        .from(friendships)
        .where(or(eq(friendships.requesterId, user.id), eq(friendships.addresseeId, user.id)));
      const hasPayments = await this.remove(tx, current, deletedAt, deleteMessages);
      const { email, firstName, locale } = current;
      return {
        deletedAt,
        person: { email, firstName, locale },
        hasPayments,
        friends: friends.map((row) => (row.requesterId === user.id ? row.addresseeId : row.requesterId)),
      };
    });

    // No personal data. After restoring a backup, `account:delete-again` needs these three.
    this.log.info({ userId: user.id, deletedAt: done.deletedAt, hidesMessages: deleteMessages }, 'Account deleted');
    this.realtime.disconnect(user.id);
    this.realtime.send(done.friends, 'friends');
    this.background.run('account deleted', () => this.advance(user.id));
    this.background.run('account deleted email', async () => {
      const { email, firstName, locale } = done.person;
      const mail = accountDeletedMail(locale, firstName, this.config.APP_URL, {
        hasPayments: done.hasPayments,
        hidesMessages: deleteMessages,
        wasSuspended: status === 'suspended',
        wasUnused: reason === 'unused',
        contact: this.config.PRIVACY_EMAIL,
      });
      await this.mailer.send({ to: email, ...mail });
    });
    if (deleteMessages) this.background.run('messages hidden', () => this.tellConversations(user.id));
  }

  /** Returns whether who they were is kept, because they paid online. */
  private async remove(tx: Transaction, user: UserRow, deletedAt: Date, hidesMessages: boolean): Promise<boolean> {
    const paying = await tx
      .select({ id: payments.id })
      .from(payments)
      .where(and(eq(payments.payerId, user.id), inArray(payments.status, ['paid', 'pending'])))
      .limit(1);
    const { id, email, firstName, lastName, locale } = user;
    if (paying.length > 0) {
      const identity = { email, firstName, lastName, locale };
      await tx.insert(deletedIdentities).values({ userId: id, ...identity }).onDuplicateKeyUpdate({ set: identity });
    }
    if (user.status === 'suspended') await this.barredAddresses.add(tx, id, email, deletedAt);
    await tx.delete(pendingRegistrations).where(eq(pendingRegistrations.email, email));
    await tx.update(users).set({ sessionEpoch: user.sessionEpoch + 1 }).where(eq(users.id, id));
    await eraseAccount(tx, this.images, id, hidesMessages);
    const job = { deletedAt, hidesMessages, erasedAt: null, completedAt: null, nextStepAt: deletedAt, attempts: 0 };
    await tx.insert(accountDeletions).values({ userId: id, ...job }).onDuplicateKeyUpdate({ set: job });
    return paying.length > 0;
  }

  /** Runs with the payment check. Safe to run in several places at once and after any interruption. */
  async tick(): Promise<void> {
    if (this.isTicking) return;
    this.isTicking = true;
    try {
      const due = await this.db
        .select({ userId: accountDeletions.userId })
        .from(accountDeletions)
        .where(and(isNull(accountDeletions.completedAt), lte(accountDeletions.nextStepAt, new Date())))
        .orderBy(asc(accountDeletions.nextStepAt))
        .limit(BATCH);
      for (const { userId } of due) {
        await this.advance(userId).catch((error: unknown) => this.log.error({ err: error, userId }, 'Account deletion step failed'));
      }
    } finally {
      this.isTicking = false;
    }
  }

  private async advance(userId: string): Promise<void> {
    const where = eq(accountDeletions.userId, userId);
    const now = new Date();
    const [claimed] = await this.db
      .update(accountDeletions)
      .set({ nextStepAt: new Date(now.getTime() + CLAIMED_MS) })
      .where(and(where, isNull(accountDeletions.completedAt), lte(accountDeletions.nextStepAt, now)));
    if (claimed.affectedRows === 0) return;
    const [job] = await this.db.select().from(accountDeletions).where(where);
    if (!job) return;
    const { deletedAt, hidesMessages, attempts } = job;

    let failures = 0;
    const attempt = async (what: string, work: () => Promise<unknown>) => {
      try {
        await work();
      } catch (error) {
        failures++;
        this.log.error({ err: error, userId, what }, 'Could not finish a part of deleting an account');
      }
    };

    let { erasedAt } = job;
    if (!erasedAt) {
      await attempt('bookings and matches', () => this.letGo(userId, deletedAt, attempt));
      await attempt('personal data', () =>
        transactionWithRetry(this.db, (tx) => eraseAccount(tx, this.images, userId, hidesMessages)),
      );
      await attempt('notifications', () => eraseNameFromNotifications(this.db, userId));
      if (failures === 0 && now.getTime() - deletedAt.getTime() >= REQUESTS_END_MS) {
        await this.forgetIdentityWithoutPayments(userId);
        erasedAt = now;
      }
    }
    let completedAt: Date | null = null;
    if (erasedAt) {
      await attempt('saved cards', async () => {
        if (await this.payments.forgetCards(userId)) completedAt = new Date();
      });
    }

    const pause =
      failures > 0
        ? Math.min(2 ** (attempts + 1), MOST_WAIT_MINUTES) * MINUTE_MS
        : erasedAt
          ? SETTLING_MS
          : Math.max(0, deletedAt.getTime() + REQUESTS_END_MS - Date.now());
    await this.db
      .update(accountDeletions)
      .set({
        erasedAt,
        completedAt,
        attempts: failures > 0 ? attempts + 1 : 0,
        nextStepAt: new Date(Date.now() + pause),
      })
      .where(where);
  }

  /** Cancels, leaves and takes back. What fails is counted, and does not stop the rest. */
  private async letGo(
    userId: string,
    at: Date,
    attempt: (what: string, work: () => Promise<unknown>) => Promise<void>,
  ): Promise<void> {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId));
    if (!user) return;
    // First, so that a payment that arrived just now confirms its booking before that is cancelled.
    await attempt('open payment pages', () => this.payments.releasePayer(userId));

    const organised = await this.db
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(eq(bookings.organiserId, userId), eq(bookings.status, 'confirmed'), gt(bookings.startsAt, at)));
    for (const { id } of organised) await attempt('cancelling', () => this.bookings.cancelAsPlayer(user, id, at));

    const joined = await this.db
      .select({ id: bookings.id })
      .from(bookingPlayers)
      .innerJoin(bookings, eq(bookings.id, bookingPlayers.bookingId))
      .where(
        and(
          eq(bookingPlayers.userId, userId),
          eq(bookingPlayers.status, 'joined'),
          ne(bookings.organiserId, userId),
          eq(bookings.status, 'confirmed'),
          // One that started meanwhile can only be left as it is.
          gt(bookings.startsAt, new Date()),
        ),
      );
    for (const { id } of joined) await attempt('leaving', () => this.matches.leave(user, id, at));
    await attempt('invitations', () => this.matches.forget(userId));
  }

  private async forgetIdentityWithoutPayments(userId: string): Promise<void> {
    const [paying] = await this.db
      .select({ id: payments.id })
      .from(payments)
      .where(and(eq(payments.payerId, userId), inArray(payments.status, ['paid', 'pending'])))
      .limit(1);
    if (!paying) await this.db.delete(deletedIdentities).where(eq(deletedIdentities.userId, userId));
  }

  private async tellConversations(userId: string): Promise<void> {
    const mine = await this.db
      .select({ id: conversationMembers.conversationId })
      .from(conversationMembers)
      .where(eq(conversationMembers.userId, userId));
    for (const { id } of mine) {
      const others = await this.db
        .select({ id: conversationMembers.userId })
        .from(conversationMembers)
        .where(and(eq(conversationMembers.conversationId, id), ne(conversationMembers.userId, userId)));
      this.realtime.send(others.map((member) => member.id), 'conversation', id);
    }
  }
}
