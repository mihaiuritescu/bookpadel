import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  INVOICE_REQUEST_DAYS,
  type BillTo,
  type ClubInvoice,
  type ClubInvoicesResponse,
  type InvoiceBuyer,
  type InvoiceDocument,
  type IssueInvoiceInput,
  type PlayerInvoice,
} from '@bookpadel/shared';
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, lte, not, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import type { FastifyBaseLogger, FastifyRequest } from 'fastify';
import type { Config } from '../../config.ts';
import { transactionWithRetry, type Db, type Transaction } from '../../db/client.ts';
import { bookings, clubs, courts, invoiceDocuments, payments, refunds, users } from '../../db/schema.ts';
import { AppError, notFound } from '../../errors.ts';
import type { BackgroundTasks } from '../../lib/background.ts';
import { invoiceAskedMail, invoiceIssuedMail, type InvoiceNews } from '../../lib/booking-emails.ts';
import type { Mailer } from '../../lib/mailer.ts';
import type { PdfFiles } from '../../lib/pdf-files.ts';
import type { Realtime } from '../../lib/realtime.ts';
import type { UserRow } from '../../plugins/session.ts';
import { loadMailData } from '../bookings/mail-data.ts';
import { bookingTime, type BookingRow } from '../bookings/time.ts';
import { tellDeletedPlayer } from '../deletion/identity.ts';
import type { NotificationService } from '../notifications/service.ts';
import type { BillingService } from './billing.ts';

type DocumentRow = typeof invoiceDocuments.$inferSelect;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** A player can change their mind often, the club hears of it at most this often. */
const CHANGE_EMAIL_EVERY_MS = HOUR_MS;
const REMIND_AFTER_MS = 3 * DAY_MS;
const SHOWN = 100;
const BATCH = 50;

/** Paid and not given back. A refund counts from the moment it is decided. */
const keptAmount = sql<number>`${payments.amount} - (select coalesce(sum(${refunds.amount}), 0) from ${refunds} where ${refunds.paymentId} = ${payments.id})`.mapWith(Number);
const isRequested = isNotNull(payments.buyer);

/** One invoice or credit note, with everything around it. */
interface Item {
  view: ClubInvoice;
  booking: BookingRow;
  payerId: string;
  ownerId: string;
  file: string | null;
  /** What the club's next email about it is. */
  news: InvoiceNews;
}

/**
 * Players ask, clubs make the invoice in their own software and say so here.
 * This app issues nothing itself.
 */
export class InvoiceRequests {
  private isTicking = false;

  constructor(
    private readonly db: Db,
    private readonly billing: BillingService,
    private readonly files: PdfFiles,
    private readonly mailer: Mailer,
    private readonly config: Config,
    private readonly background: BackgroundTasks,
    private readonly realtime: Realtime,
    private readonly notifications: NotificationService,
    private readonly log: FastifyBaseLogger,
  ) {}

  // ---- Players

  async forPlayer(userId: string, bookingId: string): Promise<PlayerInvoice[]> {
    const rows = await this.db
      .select({ payment: payments, kept: keptAmount })
      .from(payments)
      .innerJoin(bookings, eq(bookings.id, payments.bookingId))
      .where(and(eq(payments.bookingId, bookingId), eq(payments.payerId, userId), eq(payments.status, 'paid')))
      .orderBy(asc(payments.id));
    const documents = await this.db
      .select()
      .from(invoiceDocuments)
      .where(inArray(invoiceDocuments.paymentId, [...rows.map((row) => row.payment.id), '']))
      .orderBy(asc(invoiceDocuments.createdAt));
    return rows.map(({ payment, kept }) => {
      const mine = documents.filter((document) => document.paymentId === payment.id);
      return {
        paymentId: payment.id,
        amount: kept,
        buyer: payment.buyer,
        canAsk: mine.length === 0 && kept > 0 && isRecent(payment.paidAt),
        documents: mine.map(toDocument),
      };
    });
  }

  /** Asks, changes who it is for, or takes it back. */
  async ask(user: UserRow, paymentId: string, billTo: BillTo): Promise<PlayerInvoice[]> {
    const [found] = await this.db
      .select({ bookingId: payments.bookingId })
      .from(payments)
      .where(and(eq(payments.id, paymentId), eq(payments.payerId, user.id), eq(payments.status, 'paid')));
    if (!found) throw notFound();
    await transactionWithRetry(this.db, async (tx) => {
      // The lock comes first: what is read afterwards is then up to date.
      await lockBooking(tx, found.bookingId);
      const [row] = await tx
        .select({ payment: payments, kept: keptAmount, document: invoiceDocuments })
        .from(payments)
        .innerJoin(bookings, eq(bookings.id, payments.bookingId))
        .leftJoin(invoiceDocuments, eq(invoiceDocuments.subjectId, payments.id))
        .where(eq(payments.id, paymentId));
      const { payment, kept, document } = row!;
      if (document) throw new AppError(409, 'invoice_issued');
      if (!payment.buyer && (kept <= 0 || !isRecent(payment.paidAt))) throw new AppError(409, 'invoice_too_late');
      const buyer = await this.billing.buyer(tx, user, billTo);
      // What the club was told stays: the regular check tells it what is different.
      await tx.update(payments).set({ buyer }).where(eq(payments.id, paymentId));
    });
    return this.forPlayer(user.id, found.bookingId);
  }

  // ---- Clubs

  async forClub(ownerId: string): Promise<ClubInvoicesResponse> {
    const mine = eq(clubs.ownerId, ownerId);
    const [todo, done] = [await this.items(this.db, mine, 'todo'), await this.items(this.db, mine, 'done')];
    return { todo: todo.map((item) => item.view), done: done.map((item) => item.view) };
  }

  /** Says that it was made, or corrects the number. */
  async issue(ownerId: string, id: string, { number, version }: IssueInvoiceInput): Promise<ClubInvoicesResponse> {
    const { booking } = await this.find(this.db, ownerId, id);
    const issued = await transactionWithRetry(this.db, async (tx) => {
      await lockBooking(tx, booking.id);
      // Again, now that neither the buyer nor the amount can change.
      const item = await this.find(tx, ownerId, id);
      if (item.view.document) {
        await tx.update(invoiceDocuments).set({ number }).where(eq(invoiceDocuments.subjectId, id));
        return null;
      }
      if (item.view.version !== version) throw new AppError(409, 'invoice_changed');
      const { kind, amount } = item.view;
      const paymentId = await this.paymentOf(tx, item);
      await tx.insert(invoiceDocuments).values({ subjectId: id, paymentId, kind, amount, number });
      if (kind === 'invoice') {
        await tx.update(refunds).set({ isBeforeInvoice: true }).where(eq(refunds.paymentId, paymentId));
      }
      return item;
    });
    if (issued) this.tellPlayer(issued, number);
    return this.forClub(ownerId);
  }

  async attach(ownerId: string, id: string, request: FastifyRequest): Promise<ClubInvoicesResponse> {
    const item = await this.find(this.db, ownerId, id);
    if (!item.view.document) throw notFound();
    const file = await this.files.saveUpload(request);
    await this.db.update(invoiceDocuments).set({ file }).where(eq(invoiceDocuments.subjectId, id));
    if (item.file) await this.files.remove(item.file);
    // The file comes after the number, which the player may already be looking at.
    this.realtime.send([item.payerId], 'match', item.booking.id);
    return this.forClub(ownerId);
  }

  /** For the player who paid and for the club, nobody else. */
  async download(userId: string, id: string): Promise<{ name: string; content: Buffer }> {
    const [row] = await this.db
      .select({ document: invoiceDocuments, payerId: payments.payerId, ownerId: clubs.ownerId })
      .from(invoiceDocuments)
      .innerJoin(payments, eq(payments.id, invoiceDocuments.paymentId))
      .innerJoin(bookings, eq(bookings.id, payments.bookingId))
      .innerJoin(clubs, eq(clubs.id, bookings.clubId))
      .where(eq(invoiceDocuments.subjectId, id));
    if (!row?.document.file || (row.payerId !== userId && row.ownerId !== userId)) throw notFound();
    const name = `${row.document.kind === 'invoice' ? 'factura' : 'storno'}-${row.document.number.replace(/[^\w-]+/g, '-')}.pdf`;
    return { name, content: await this.files.read(row.document.file) };
  }

  // ---- The regular check

  /** Tells clubs what they were asked for and what changed, and reminds them once. Safe to run in several places at once. */
  async tick(): Promise<void> {
    if (this.isTicking) return;
    this.isTicking = true;
    try {
      for (const item of await this.untold(this.db)) {
        await this.tellClub(item).catch((error: unknown) =>
          this.log.error({ err: error, id: item.view.id }, 'Could not ask a club for an invoice'),
        );
      }
    } finally {
      this.isTicking = false;
    }
  }

  private async tellClub({ view: { id }, booking, ownerId }: Item): Promise<void> {
    // Read first, so that the email follows right after the check under the lock.
    const data = await loadMailData(this.db, booking.id);
    const [owner] = await this.db.select().from(users).where(eq(users.id, ownerId));
    if (!data || !owner) return;
    const told = await transactionWithRetry(this.db, async (tx) => {
      await lockBooking(tx, booking.id);
      // Again: since it was found it can have been made, changed, taken back, paid back or told.
      const [item] = await this.untold(tx, id);
      if (!item) return null;
      const { view, news } = item;
      const now = new Date();
      // Written down first: rather one email too few than one every few seconds.
      if (view.kind === 'credit_note') {
        const changes = news === 'reminder' ? { invoiceRemindedAt: now } : { invoiceAskedAt: now };
        await tx.update(refunds).set(changes).where(eq(refunds.id, id));
      } else {
        const changes =
          news === 'reminder'
            ? { invoiceRemindedAt: now }
            : { invoiceAskedAt: now, invoiceRemindedAt: null, invoiceToldBuyer: news === 'withdrawn' ? null : view.buyer };
        await tx.update(payments).set(changes).where(eq(payments.id, id));
      }
      return item;
    });
    if (!told) return;
    const { view, news } = told;
    const details = { ...data, amount: view.amount, dueAt: null, isOrganiser: false };
    const about = { kind: view.kind, buyer: view.buyer.name, invoiceNumber: view.invoiceNumber, news };
    const mail = invoiceAskedMail(owner.locale, owner.firstName, details, `${this.config.APP_URL}/club/invoicing`, about);
    await this.mailer.send({ to: owner.email, ...mail });
  }

  private tellPlayer({ view, booking, payerId }: Item, number: string): void {
    this.background.run('invoice issued', async () => {
      const data = await loadMailData(this.db, booking.id);
      const [payer] = await this.db.select().from(users).where(eq(users.id, payerId));
      if (!data || !payer) return;
      if (payer.status === 'deleted') {
        const deps = { db: this.db, mailer: this.mailer, config: this.config };
        await tellDeletedPlayer(deps, payerId, booking.id, view.amount, { kind: 'invoice_issued', number });
        return;
      }
      const { date, start } = bookingTime(booking, data.timezone);
      await this.notifications.send([payerId], 'invoice_issued', {
        match: { id: booking.id, clubName: data.club, date, start },
        amount: view.amount,
      });
      const details = { ...data, amount: view.amount, dueAt: null, isOrganiser: booking.organiserId === payerId };
      const link = `${this.config.APP_URL}/bookings/${booking.id}`;
      await this.mailer.send({ to: payer.email, ...invoiceIssuedMail(payer.locale, payer.firstName, details, link, view.kind, number) });
    });
  }

  // ---- Reading

  private async find(db: Db | Transaction, ownerId: string, id: string): Promise<Item> {
    const mine = eq(clubs.ownerId, ownerId);
    const found =
      (await this.invoices(db, and(mine, isRequested, eq(payments.id, id), or(isNotNull(invoiceDocuments.subjectId), sql`${keptAmount} > 0`)), 1))[0] ??
      (await this.creditNotes(db, and(mine, eq(refunds.id, id)), 1))[0];
    if (!found) throw notFound();
    return found;
  }

  private async paymentOf(tx: Transaction, { view }: Item): Promise<string> {
    if (view.kind === 'invoice') return view.id;
    const [refund] = await tx.select({ paymentId: refunds.paymentId }).from(refunds).where(eq(refunds.id, view.id));
    return refund!.paymentId;
  }

  private async items(db: Db, mine: SQL, which: 'todo' | 'done'): Promise<Item[]> {
    const isOpen = which === 'todo';
    const invoices = await this.invoices(
      db,
      and(mine, isRequested, isOpen ? isInvoiceOpen() : isNotNull(invoiceDocuments.subjectId)),
      SHOWN,
      isOpen,
    );
    const notes = await this.creditNotes(
      db,
      and(mine, isOpen ? isNull(invoiceDocuments.subjectId) : isNotNull(invoiceDocuments.subjectId)),
      SHOWN,
      isOpen,
    );
    const order = isOpen ? 1 : -1;
    return [...invoices, ...notes].sort((a, b) => order * a.view.paidAt.localeCompare(b.view.paidAt));
  }

  /** What clubs should get an email about now: all of it, or one if it still needs one. */
  private async untold(db: Db | Transaction, id?: string): Promise<Item[]> {
    const now = Date.now();
    const canHearOfChange = new Date(now - CHANGE_EMAIL_EVERY_MS);
    const canBeReminded = new Date(now - REMIND_AFTER_MS);
    // MySQL compares JSON by its content, and `<=>` also when one side is empty.
    const isAsTold = sql`${payments.buyer} <=> ${payments.invoiceToldBuyer}`;
    const invoices = await this.invoices(
      db,
      and(
        id ? eq(payments.id, id) : undefined,
        or(
          and(isRequested, isNull(payments.invoiceAskedAt)),
          and(lte(payments.invoiceAskedAt, canHearOfChange), not(isAsTold)),
          and(isRequested, isAsTold, isNull(payments.invoiceRemindedAt), lt(payments.invoiceAskedAt, canBeReminded)),
        ),
        // Last, because it adds up the refunds of every row that gets this far.
        isInvoiceOpen(),
      ),
      BATCH,
    );
    const notes = await this.creditNotes(
      db,
      and(
        id ? eq(refunds.id, id) : undefined,
        isNull(invoiceDocuments.subjectId),
        or(isNull(refunds.invoiceAskedAt), and(isNull(refunds.invoiceRemindedAt), lt(refunds.invoiceAskedAt, canBeReminded))),
      ),
      BATCH,
    );
    return [...invoices, ...notes];
  }

  private async invoices(db: Db | Transaction, where: SQL | undefined, limit: number, oldestFirst = true): Promise<Item[]> {
    const rows = await db
      .select({ payment: payments, booking: bookings, court: courts, club: clubs, document: invoiceDocuments, kept: keptAmount })
      .from(payments)
      .innerJoin(bookings, eq(bookings.id, payments.bookingId))
      .innerJoin(courts, eq(courts.id, bookings.courtId))
      .innerJoin(clubs, eq(clubs.id, bookings.clubId))
      .leftJoin(invoiceDocuments, eq(invoiceDocuments.subjectId, payments.id))
      .where(and(eq(payments.status, 'paid'), where))
      .orderBy(oldestFirst ? asc(payments.paidAt) : desc(payments.paidAt))
      .limit(limit);
    return rows.map(({ payment, booking, court, club, document, kept }) =>
      toItem({
        id: payment.id,
        kind: 'invoice',
        // What was on it stays true, also after a later refund.
        amount: document?.amount ?? kept,
        // Empty once it was taken back: then it is about who the club was told of.
        buyer: (payment.buyer ?? payment.invoiceToldBuyer)!,
        paidAt: payment.paidAt!,
        payerId: payment.payerId,
        invoiceNumber: null,
        news: newsOf(payment),
        booking, court, club, document,
      }),
    );
  }

  private async creditNotes(db: Db | Transaction, where: SQL | undefined, limit: number, oldestFirst = true): Promise<Item[]> {
    const invoice = alias(invoiceDocuments, 'invoice');
    const rows = await db
      .select({ refund: refunds, payment: payments, booking: bookings, court: courts, club: clubs, document: invoiceDocuments, number: invoice.number })
      .from(refunds)
      .innerJoin(payments, eq(payments.id, refunds.paymentId))
      .innerJoin(invoice, eq(invoice.subjectId, payments.id))
      .innerJoin(bookings, eq(bookings.id, payments.bookingId))
      .innerJoin(courts, eq(courts.id, bookings.courtId))
      .innerJoin(clubs, eq(clubs.id, bookings.clubId))
      .leftJoin(invoiceDocuments, eq(invoiceDocuments.subjectId, refunds.id))
      .where(and(eq(refunds.isBeforeInvoice, false), where))
      .orderBy(oldestFirst ? asc(refunds.createdAt) : desc(refunds.createdAt))
      .limit(limit);
    return rows.map(({ refund, payment, booking, court, club, document, number }) =>
      toItem({
        id: refund.id,
        kind: 'credit_note',
        amount: refund.amount,
        buyer: payment.buyer!,
        paidAt: refund.createdAt,
        payerId: payment.payerId,
        invoiceNumber: number,
        news: refund.invoiceAskedAt ? 'reminder' : 'asked',
        booking, court, club, document,
      }),
    );
  }
}

const isRecent = (paidAt: Date | null) => !!paidAt && paidAt.getTime() > Date.now() - INVOICE_REQUEST_DAYS * DAY_MS;

const isInvoiceOpen = () => and(isNull(invoiceDocuments.subjectId), sql`${keptAmount} > 0`);

function newsOf({ buyer, invoiceAskedAt, invoiceToldBuyer }: typeof payments.$inferSelect): InvoiceNews {
  if (!invoiceAskedAt) return 'asked';
  if (!buyer) return 'withdrawn';
  if (!invoiceToldBuyer) return 'asked';
  // Not as text: MySQL stores the fields in an order of its own.
  return isDeepStrictEqual(buyer, invoiceToldBuyer) ? 'reminder' : 'changed';
}

/** Refunds lock it too, so the amount cannot change in between. */
const lockBooking = (tx: Transaction, id: string) =>
  tx.select({ id: bookings.id }).from(bookings).where(eq(bookings.id, id)).for('update');

const toDocument = (row: DocumentRow): InvoiceDocument => ({
  id: row.subjectId,
  kind: row.kind,
  number: row.number,
  hasFile: row.file !== null,
});

const versionOf = (buyer: InvoiceBuyer, amount: number) =>
  createHash('sha256').update(JSON.stringify([buyer, amount])).digest('hex').slice(0, 16);

function toItem(row: {
  id: string;
  kind: ClubInvoice['kind'];
  amount: number;
  buyer: InvoiceBuyer;
  paidAt: Date;
  payerId: string;
  invoiceNumber: string | null;
  news: InvoiceNews;
  booking: BookingRow;
  court: typeof courts.$inferSelect;
  club: typeof clubs.$inferSelect;
  document: DocumentRow | null;
}): Item {
  const { date, start, duration } = bookingTime(row.booking, row.club.timezone);
  return {
    view: {
      id: row.id,
      kind: row.kind,
      amount: row.amount,
      buyer: row.buyer,
      paidAt: row.paidAt.toISOString(),
      booking: { date, start, duration, courtName: row.court.name },
      invoiceNumber: row.invoiceNumber,
      document: row.document && toDocument(row.document),
      version: versionOf(row.buyer, row.amount),
    },
    booking: row.booking,
    payerId: row.payerId,
    ownerId: row.club.ownerId,
    file: row.document?.file ?? null,
    news: row.news,
  };
}
