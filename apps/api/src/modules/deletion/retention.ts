import { and, eq, inArray, isNotNull, isNull, lte, ne, notExists, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import type { FastifyBaseLogger } from 'fastify';
import { transactionWithRetry, type Db } from '../../db/client.ts';
import {
  accountDeletions,
  barredAddresses,
  bookingPlayers,
  bookings,
  conversationMembers,
  conversations,
  deletedIdentities,
  invoiceDocuments,
  messages,
  payments,
  refunds,
  reports,
  users,
} from '../../db/schema.ts';
import { groupBy } from '../../lib/group-by.ts';
import type { PdfFiles } from '../../lib/pdf-files.ts';
import {
  daysBefore,
  DOCUMENT_YEARS,
  documentsKeptUntil,
  HIDDEN_MESSAGE_DAYS,
  IDENTITY_YEARS,
  monthsBefore,
  PROOF_YEARS,
  REPORT_MONTHS,
  yearsAfter,
  yearsBefore,
} from './periods.ts';

const EVERY_MS = 60 * 60 * 1000;
const latest = (moments: (Date | null)[]) => new Date(Math.max(...moments.map((moment) => moment?.getTime() ?? 0)));

/**
 * Erases what was kept of deleted accounts when its time is over. Every rule only looks at what
 * is stored, so it also works after a restart or a restored backup. People who still have an
 * account are only touched where the last reader of a conversation is gone.
 */
export class Retention {
  private nextRun = 0;
  private isRunning = false;

  constructor(
    private readonly db: Db,
    private readonly files: PdfFiles,
    private readonly log: FastifyBaseLogger,
  ) {}

  /** Called with every check, works once an hour. */
  async tick(): Promise<void> {
    if (Date.now() < this.nextRun) return;
    this.nextRun = Date.now() + EVERY_MS;
    await this.run();
  }

  async run(now = new Date()): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    try {
      const rules = {
        'hidden messages': () => this.hiddenMessages(now),
        'declined requests': () => this.declinedRequests(now),
        'conversations without readers': () => this.unreadableConversations(),
        identities: () => this.identities(now),
        'invoice details without an invoice': () => this.unneededBuyers(),
        payments: () => this.payments(now),
        reports: () => this.reports(now),
        'barred addresses': () => this.barred(now),
        proofs: () => this.proofs(now),
      };
      for (const [rule, erase] of Object.entries(rules)) {
        await erase().catch((error: unknown) => this.log.error({ err: error, rule }, 'Could not erase what is no longer kept'));
      }
    } finally {
      this.isRunning = false;
    }
  }

  private async hiddenMessages(now: Date): Promise<void> {
    await this.db
      .update(messages)
      .set({ body: '' })
      .where(and(lte(messages.hiddenAt, daysBefore(now, HIDDEN_MESSAGE_DAYS)), ne(messages.body, '')));
  }

  /** Nobody is shown these any more. They wait a while, so that they can still be reported. */
  private async declinedRequests(now: Date): Promise<void> {
    const gone = await this.db
      .select({ id: conversations.id })
      .from(conversations)
      .innerJoin(users, eq(users.id, conversations.requestedBy))
      .leftJoin(accountDeletions, eq(accountDeletions.userId, users.id))
      .where(
        and(
          eq(conversations.status, 'declined'),
          eq(users.status, 'deleted'),
          or(isNull(accountDeletions.userId), lte(accountDeletions.deletedAt, daysBefore(now, HIDDEN_MESSAGE_DAYS))),
        ),
      );
    if (gone.length > 0) await this.db.delete(conversations).where(inArray(conversations.id, gone.map((row) => row.id)));
  }

  /** Everyone in it deleted their account. Someone suspended still has one. */
  private async unreadableConversations(): Promise<void> {
    const member = alias(conversationMembers, 'member');
    const reader = alias(users, 'reader');
    const gone = await this.db
      .selectDistinct({ id: conversations.id, type: conversations.type })
      .from(conversations)
      .innerJoin(conversationMembers, eq(conversationMembers.conversationId, conversations.id))
      .innerJoin(users, and(eq(users.id, conversationMembers.userId), eq(users.status, 'deleted')))
      .where(
        notExists(
          this.db
            .select({ id: member.userId })
            .from(member)
            .innerJoin(reader, eq(reader.id, member.userId))
            .where(and(eq(member.conversationId, conversations.id), ne(reader.status, 'deleted'))),
        ),
      );
    for (const { id, type } of gone) {
      if (type === 'direct') {
        await this.db.delete(conversations).where(eq(conversations.id, id));
        continue;
      }
      // The room belongs to the match. Who left it earlier keeps their own messages.
      const deleted = this.db.select({ id: users.id }).from(users).where(eq(users.status, 'deleted'));
      await this.db
        .delete(messages)
        .where(and(eq(messages.conversationId, id), or(isNull(messages.senderId), inArray(messages.senderId, deleted))));
    }
  }

  private async identities(now: Date): Promise<void> {
    const kept = await this.db
      .select({ userId: deletedIdentities.userId, deletedAt: accountDeletions.deletedAt })
      .from(deletedIdentities)
      .leftJoin(accountDeletions, eq(accountDeletions.userId, deletedIdentities.userId));
    for (const { userId, deletedAt } of kept) {
      const played = await this.db
        .select({ endsAt: bookings.endsAt })
        .from(bookingPlayers)
        .innerJoin(bookings, eq(bookings.id, bookingPlayers.bookingId))
        .where(and(eq(bookingPlayers.userId, userId), eq(bookingPlayers.status, 'joined'), eq(bookings.status, 'confirmed')));
      const paid = await this.db
        .select()
        .from(payments)
        .where(and(eq(payments.payerId, userId), inArray(payments.status, ['paid', 'pending'])));
      const back = await this.db
        .select()
        .from(refunds)
        .where(inArray(refunds.paymentId, [...paid.map((payment) => payment.id), '']));
      // Money that still moves needs them.
      if (paid.some((payment) => payment.status === 'pending') || back.some((refund) => refund.status === 'pending')) continue;
      const moments = [
        ...played.map((row) => row.endsAt),
        ...paid.map((payment) => payment.paidAt ?? payment.createdAt),
        ...back.map((refund) => refund.createdAt),
      ];
      const last = moments.length > 0 ? latest(moments) : deletedAt;
      if (last && yearsAfter(last, IDENTITY_YEARS) > now) continue;
      await this.db.delete(deletedIdentities).where(eq(deletedIdentities.userId, userId));
    }
  }

  /** Asked for, then given back in full before the club made it: there is nothing to make. */
  private async unneededBuyers(): Promise<void> {
    const asked = await this.db
      .select({ payment: payments })
      .from(payments)
      .innerJoin(users, eq(users.id, payments.payerId))
      .leftJoin(invoiceDocuments, eq(invoiceDocuments.paymentId, payments.id))
      .where(
        and(
          eq(users.status, 'deleted'),
          eq(payments.status, 'paid'),
          or(isNotNull(payments.buyer), isNotNull(payments.invoiceToldBuyer)),
          isNull(invoiceDocuments.subjectId),
        ),
      );
    for (const { payment } of asked) {
      const back = await this.db.select().from(refunds).where(eq(refunds.paymentId, payment.id));
      if (back.some((refund) => refund.status === 'pending')) continue;
      if (back.reduce((total, refund) => total + refund.amount, 0) < payment.amount) continue;
      await this.db.update(payments).set({ buyer: null, invoiceToldBuyer: null }).where(eq(payments.id, payment.id));
    }
  }

  private async payments(now: Date): Promise<void> {
    const old = await this.db
      .select({ payment: payments })
      .from(payments)
      .innerJoin(users, eq(users.id, payments.payerId))
      .leftJoin(accountDeletions, eq(accountDeletions.userId, users.id))
      .where(
        and(
          eq(users.status, 'deleted'),
          ne(payments.status, 'pending'),
          // Cheap, and first: nothing younger can be due.
          lte(payments.createdAt, yearsBefore(now, DOCUMENT_YEARS)),
          // Removing the saved cards needs the account that took the money.
          or(isNull(accountDeletions.userId), isNotNull(accountDeletions.completedAt)),
        ),
      );
    if (old.length === 0) return;
    const ids = old.map(({ payment }) => payment.id);
    const back = groupBy(await this.db.select().from(refunds).where(inArray(refunds.paymentId, ids)), (row) => row.paymentId);
    const documents = groupBy(
      await this.db.select().from(invoiceDocuments).where(inArray(invoiceDocuments.paymentId, ids)),
      (row) => row.paymentId,
    );
    for (const { payment } of old) {
      const refunded = back.get(payment.id) ?? [];
      const issued = documents.get(payment.id) ?? [];
      if (refunded.some((refund) => refund.status === 'pending')) continue;
      const last = latest([
        payment.paidAt ?? payment.createdAt,
        ...refunded.map((refund) => refund.createdAt),
        ...issued.map((document) => document.createdAt),
      ]);
      if (documentsKeptUntil(last) > now) continue;
      // Before the rows: removing a file again is fine, losing track of one is not.
      for (const { file } of issued) if (file) await this.files.remove(file);
      await transactionWithRetry(this.db, async (tx) => {
        await tx.select({ id: bookings.id }).from(bookings).where(eq(bookings.id, payment.bookingId)).for('update');
        await tx.update(bookingPlayers).set({ paymentId: null }).where(eq(bookingPlayers.paymentId, payment.id));
        await tx.delete(invoiceDocuments).where(eq(invoiceDocuments.paymentId, payment.id));
        await tx.delete(refunds).where(eq(refunds.paymentId, payment.id));
        await tx.delete(payments).where(eq(payments.id, payment.id));
        if (payment.status !== 'paid') return;
        // Without its payments the booking would look unpaid, and its price would tell the amount.
        await tx
          .update(bookings)
          .set({ price: null, paymentState: 'settled', customerId: null, cardId: null })
          .where(eq(bookings.id, payment.bookingId));
      });
    }
  }

  private async reports(now: Date): Promise<void> {
    const deleted = this.db.select({ id: users.id }).from(users).where(eq(users.status, 'deleted'));
    await this.db
      .delete(reports)
      .where(
        and(
          lte(reports.closedAt, monthsBefore(now, REPORT_MONTHS)),
          or(inArray(reports.reporterId, deleted), inArray(reports.reportedId, deleted)),
        ),
      );
  }

  private async barred(now: Date): Promise<void> {
    await this.db.delete(barredAddresses).where(lte(barredAddresses.until, now));
  }

  private async proofs(now: Date): Promise<void> {
    await this.db
      .delete(accountDeletions)
      .where(
        and(
          isNotNull(accountDeletions.completedAt),
          lte(accountDeletions.deletedAt, yearsBefore(now, PROOF_YEARS)),
          notExists(
            this.db
              .select({ id: deletedIdentities.userId })
              .from(deletedIdentities)
              .where(eq(deletedIdentities.userId, accountDeletions.userId)),
          ),
        ),
      );
  }
}
