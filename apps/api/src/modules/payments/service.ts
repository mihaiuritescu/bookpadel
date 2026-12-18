import {
  HOLD_MINUTES,
  matchCapacity,
  MIN_ONLINE_AMOUNT,
  organiserShareOf,
  paymentDueAt,
  shareOf,
  toLocal,
  formatTime,
  type BillTo,
  type ClubPayment,
  type ClubPaymentsResponse,
  type InvoiceBuyer,
  type MatchPayment,
  type NotificationType,
  type PaymentKind,
  type PaymentOutcome,
  type ReceiptsQuery,
  type ReceiptsResponse,
} from '@bookpadel/shared';
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, lte, ne, notExists, or } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Config } from '../../config.ts';
import { transactionWithRetry, type Db, type Transaction } from '../../db/client.ts';
import { bookingPlayers, bookings, bookingSlots, clubs, courts, payments, refunds, users } from '../../db/schema.ts';
import { AppError, notFound } from '../../errors.ts';
import type { BackgroundTasks } from '../../lib/background.ts';
import {
  chargeStuckMail,
  chargeUnknownMail,
  paymentChargedMail,
  paymentFailedMail,
  paymentReminderMail,
  refundFailedMail,
} from '../../lib/booking-emails.ts';
import type { Mailer } from '../../lib/mailer.ts';
import type { Realtime } from '../../lib/realtime.ts';
import type { UserRow } from '../../plugins/session.ts';
import { loadMailData } from '../bookings/mail-data.ts';
import { bookingTime, type BookingRow } from '../bookings/time.ts';
import type { BillingService } from '../invoices/billing.ts';
import type { NotificationService } from '../notifications/service.ts';
import { keptNames, tellDeletedPlayer } from '../deletion/identity.ts';
import { fullName } from '../social/players.ts';
import { loadLedger, loadLedgers, outstanding, type Ledger } from './ledger.ts';
import { loadReceipts } from './receipts.ts';
import type { ChargeAnswer, ChargeState, CheckoutState, PaymentProvider, ProviderRefund } from './provider.ts';

type PaymentRow = typeof payments.$inferSelect;
/** A payment from a saved card, while one check works on it. */
interface Charge {
  payment: PaymentRow;
  booking: BookingRow;
  description: string;
}
type EntryRow = typeof bookingPlayers.$inferSelect;
type ClubRow = typeof clubs.$inferSelect;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** Checkout pages live a little over half an hour; after that we look what became of them. */
const FORGOTTEN_AFTER_MS = 35 * MINUTE_MS;
/** Longer than the provider can take to make a page: Stripe is asked three times, for 20 seconds each. */
const CREATING_PAGE_MS = 90_000;
const REMINDER_BEFORE_MS = 24 * HOUR_MS;
const MAX_REFUND_ATTEMPTS = 12;
/** Waiting 2, 4, 8… minutes in between, this takes about 17 hours. */
const MAX_CHARGE_ATTEMPTS = 10;
/** About half an hour after the first one. */
const TELL_ADMINS_AFTER_ATTEMPTS = 5;
/**
 * Stripe recognises a repeated charge for 24 hours. Later it would be a new one, and if
 * the first went through without us hearing about it, the card would be charged twice.
 */
const CHARGE_REPEATABLE_MS = 23 * HOUR_MS;
/**
 * A request can still be working at Stripe: we wait up to a minute for its answer, and it can
 * finish after we stopped. Until this has passed, nobody sends again and "there is none" cannot be believed.
 */
const SETTLING_MS = 3 * MINUTE_MS;
/** How often at most we ask about a charge that nobody knows the end of. */
const LOOKUP_EVERY_MINUTES = 60;
const BATCH = 50;

const outstandingOf = (booking: BookingRow, ledger: Ledger) => outstanding(booking.price, ledger);
const owesRest = (booking: BookingRow, ledger: Ledger) => booking.paymentState === 'open' && outstandingOf(booking, ledger) > 0;

export interface Providers {
  /** For new accounts and payments. Null when this server cannot take payments. */
  current: PaymentProvider | null;
  mode: ClubPaymentsResponse['provider'];
  /** The one that holds an existing account, also after switching from pretend to real payments. */
  of(account: string): PaymentProvider | null;
}

/** What happens outside payments when a booking is paid for or given up. */
export interface PaymentEvents {
  /** Runs inside the transaction that confirms the booking. */
  onConfirm(tx: Transaction, booking: BookingRow): Promise<void>;
  onConfirmed(booking: BookingRow): void;
}

/**
 * Takes money, gives it back and collects what is missing. Three rules keep it right:
 * every change locks the booking first; what is owed is always worked out from the
 * recorded payments and refunds; and anything sent to the provider has an id that
 * was saved before, so repeating it after a crash cannot happen twice.
 */
export class PaymentService {
  events?: PaymentEvents;
  private isTicking = false;

  constructor(
    private readonly db: Db,
    private readonly providers: Providers,
    private readonly mailer: Mailer,
    private readonly config: Config,
    private readonly background: BackgroundTasks,
    private readonly realtime: Realtime,
    private readonly notifications: NotificationService,
    private readonly billing: BillingService,
    private readonly log: FastifyBaseLogger,
  ) {}

  // ---- What a club accepts

  takesOnline(club: Pick<ClubRow, 'canCharge' | 'paymentAccount'>): boolean {
    if (!club.canCharge || !club.paymentAccount || !this.providers.current) return false;
    return this.providers.of(club.paymentAccount) === this.providers.current;
  }

  // ---- Paying

  /** The first payment of a new booking, written together with it. */
  async begin(
    tx: Transaction,
    input: {
      bookingId: string;
      payerId: string;
      account: string;
      kind: PaymentKind;
      amount: number;
      buyer: InvoiceBuyer | null;
      description?: string;
    },
  ): Promise<string> {
    const [created] = await tx.insert(payments).values(input).$returningId();
    return created!.id;
  }

  /** Asks the provider for the page where someone can pay. */
  async openCheckout(paymentId: string): Promise<string> {
    const [row] = await this.db
      .select({ payment: payments, booking: bookings, payer: users, club: clubs })
      .from(payments)
      .innerJoin(bookings, eq(bookings.id, payments.bookingId))
      .innerJoin(users, eq(users.id, payments.payerId))
      .innerJoin(clubs, eq(clubs.id, bookings.clubId))
      .where(eq(payments.id, paymentId));
    const { payment, booking, payer, club } = row!;
    const provider = this.providers.of(payment.account);
    if (!provider) throw new AppError(409, 'payment_unavailable');
    let sessionId: string;
    try {
      const page = `${this.config.APP_URL}/bookings/${booking.id}`;
      const created = await provider.createCheckout({
        paymentId,
        bookingId: booking.id,
        account: payment.account,
        amount: payment.amount,
        description: describe(booking, club),
        email: payer.email,
        locale: payer.locale,
        saveCard: booking.status === 'pending' && booking.paymentMode === 'split',
        successUrl: `${page}?paid=1&payment=${paymentId}`,
        cancelUrl: page,
      });
      sessionId = created.sessionId;
      const [saved] = await this.db
        .update(payments)
        .set({ sessionId, sessionUrl: created.url })
        .where(and(eq(payments.id, paymentId), eq(payments.status, 'pending')));
      if (saved.affectedRows > 0) return created.url;
    } catch (error) {
      this.log.error({ err: error, paymentId }, 'Could not open a payment page');
      await this.settle(paymentId, { status: 'expired' });
      // No card was involved yet, so the message must not blame one.
      throw new AppError(502, 'payment_provider_failed');
    }
    // Given up meanwhile, so nobody gets this address. The id is kept to recognise money that arrives anyway.
    try {
      await this.db.update(payments).set({ sessionId }).where(eq(payments.id, paymentId));
      await this.settle(paymentId, await provider.closeCheckout(payment.account, sessionId));
    } catch (error) {
      this.log.error({ err: error, paymentId }, 'Could not close a payment page that came too late');
    }
    throw new AppError(409, 'nothing_due');
  }

  /** Pays one's own part, or as the organiser everything that is missing. */
  async pay(user: UserRow, bookingId: string, what: 'share' | 'rest', billTo: BillTo): Promise<string> {
    const { paymentId, url, outdated } = await transactionWithRetry(this.db, async (tx) => {
      const { booking, capacity, club } = await this.lock(tx, bookingId);
      const entries = await tx.select().from(bookingPlayers).where(eq(bookingPlayers.bookingId, bookingId));
      const due = dues(booking, capacity, entries, await loadLedger(tx, bookingId), user.id);
      const amount = what === 'share' ? due.myShare : due.rest;
      if (amount === 0) throw new AppError(409, 'nothing_due');
      const [charging] = await tx
        .select({ id: payments.id })
        .from(payments)
        .where(and(eq(payments.bookingId, bookingId), eq(payments.kind, 'auto'), eq(payments.status, 'pending')));
      // The saved card is being charged for the same amount, or may have been.
      if (charging) throw new AppError(409, 'charge_in_progress');
      const account = club.paymentAccount;
      if (!account || !this.takesOnline(club)) throw new AppError(409, 'payment_unavailable');
      const open = await tx
        .select()
        .from(payments)
        .where(
          and(
            eq(payments.bookingId, bookingId),
            eq(payments.payerId, user.id),
            eq(payments.kind, what),
            eq(payments.status, 'pending'),
          ),
        );
      // Coming back to a page that is still right continues there.
      const same = open.find((payment) => payment.amount === amount && payment.sessionUrl && isRecent(payment));
      // Giving that one up would leave a page open that nobody watches.
      if (!same && open.some(isBeingCreated)) throw new AppError(409, 'payment_in_progress');
      const buyer = await this.billing.buyer(tx, user, billTo);
      if (same) await tx.update(payments).set({ buyer }).where(eq(payments.id, same.id));
      const id = same?.id ?? (await this.begin(tx, { bookingId, payerId: user.id, account, kind: what, amount, buyer }));
      return { paymentId: id, url: same?.sessionUrl ?? null, outdated: open.filter((payment) => payment !== same) };
    });
    for (const payment of outdated) await this.close(payment);
    if (outdated.length > 0) {
      const [paid] = await this.db
        .select({ id: payments.id })
        .from(payments)
        .where(and(inArray(payments.id, outdated.map((payment) => payment.id)), eq(payments.status, 'paid')));
      if (paid) {
        // One of them was paid, so what we were about to ask for is no longer right.
        const [unneeded] = await this.db.select().from(payments).where(eq(payments.id, paymentId));
        await this.close(unneeded!);
        return this.pay(user, bookingId, what, billTo);
      }
    }
    return url ?? this.openCheckout(paymentId);
  }

  /** The page of a booking that is still waiting for its first payment. */
  async continueCheckout(user: UserRow, bookingId: string): Promise<string> {
    const [row] = await this.db
      .select({ payment: payments, booking: bookings })
      .from(payments)
      .innerJoin(bookings, eq(bookings.id, payments.bookingId))
      .where(and(eq(bookings.id, bookingId), eq(payments.payerId, user.id), eq(payments.status, 'pending')));
    if (row?.booking.status !== 'pending') throw new AppError(409, 'nothing_due');
    if (isBeingCreated(row.payment)) throw new AppError(409, 'payment_in_progress');
    if (!row.payment.sessionUrl) throw new AppError(409, 'nothing_due');
    return row.payment.sessionUrl;
  }

  /**
   * Someone came back from paying. Asks the provider instead of believing the
   * browser, and does not wait for the webhook. Also asks about pages of payments
   * that were given up, as long as those can still be open.
   *
   * Says how the payment they came back from ended, or else their latest.
   */
  async refresh(userId: string, bookingId: string, paymentId?: string): Promise<PaymentOutcome | null> {
    const mine = and(eq(payments.bookingId, bookingId), eq(payments.payerId, userId));
    const mightBePaid = or(
      eq(payments.status, 'pending'),
      and(
        eq(payments.status, 'expired'),
        isNotNull(payments.sessionId),
        gt(payments.createdAt, new Date(Date.now() - FORGOTTEN_AFTER_MS)),
      ),
    );
    for (const payment of await this.db.select().from(payments).where(and(mine, mightBePaid))) await this.check(payment);

    const [payment] = await this.db
      .select()
      .from(payments)
      .where(and(mine, paymentId ? eq(payments.id, paymentId) : undefined))
      .orderBy(desc(payments.id))
      .limit(1);
    if (!payment) return null;
    const back = await this.db.select().from(refunds).where(eq(refunds.paymentId, payment.id));
    let { status }: { status: PaymentOutcome['status'] } = payment;
    if (back.some((refund) => refund.isLate)) status = 'late';
    else if (back.reduce((total, refund) => total + refund.amount, 0) >= payment.amount) status = 'returned';
    return { status, amount: payment.amount };
  }

  /** Gives a court back that someone was about to pay for. */
  async abandon(userId: string, bookingId?: string): Promise<void> {
    const holds = await this.db
      .select({ payment: payments })
      .from(bookings)
      .innerJoin(payments, eq(payments.bookingId, bookings.id))
      .where(
        and(
          eq(bookings.organiserId, userId),
          eq(bookings.status, 'pending'),
          eq(payments.status, 'pending'),
          bookingId ? eq(bookings.id, bookingId) : undefined,
        ),
      );
    if (holds.some(({ payment }) => isBeingCreated(payment))) throw new AppError(409, 'payment_in_progress');
    for (const { payment } of holds) await this.close(payment);
  }

  // ---- Giving money back, inside the caller's transaction and lock

  /** Everything that was paid, to whoever paid it. */
  async refundAll(tx: Transaction, booking: BookingRow): Promise<void> {
    const paid = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.bookingId, booking.id), eq(payments.status, 'paid')));
    for (const payment of paid) await this.refund(tx, payment, payment.amount);
    // A charge without an answer is looked up soon, not at its next attempt hours from now: it may have to go back.
    const soon = new Date(Date.now() + SETTLING_MS);
    await tx
      .update(payments)
      .set({ nextAttemptAt: soon })
      .where(
        and(
          eq(payments.bookingId, booking.id),
          eq(payments.kind, 'auto'),
          eq(payments.status, 'pending'),
          gt(payments.nextAttemptAt, soon),
        ),
      );
    if (booking.paymentState) await tx.update(bookings).set({ paymentState: 'settled' }).where(eq(bookings.id, booking.id));
  }

  /**
   * A player goes. Until the deadline they get their part back; afterwards the
   * court is paid for and nothing changes, so the organiser may not send them away.
   */
  async playerLeaves(tx: Transaction, booking: BookingRow, entry: EntryRow, isRemoved: boolean, at = new Date()): Promise<void> {
    if (!entry.paymentId) return;
    const isOpen = booking.paymentState === 'open' && booking.paymentDueAt! > at;
    if (!isOpen) {
      if (isRemoved) throw new AppError(409, 'player_paid');
      return;
    }
    const [payment] = await tx.select().from(payments).where(eq(payments.id, entry.paymentId));
    if (payment) await this.refund(tx, payment, payment.amount);
    await tx.update(bookingPlayers).set({ paymentId: null }).where(eq(bookingPlayers.id, entry.id));
  }

  // ---- For deleted accounts

  /** Closes every page this person could still pay on. Throws while one is still being made. */
  async releasePayer(userId: string): Promise<void> {
    const open = await this.db
      .select()
      .from(payments)
      .where(and(eq(payments.payerId, userId), eq(payments.status, 'pending'), ne(payments.kind, 'auto')));
    if (open.some(isBeingCreated)) throw new AppError(409, 'payment_in_progress');
    for (const payment of open) await this.close(payment);
  }

  /**
   * Removes the saved cards of a deleted player's bookings, each once nothing can still need it.
   * Returns whether none is left.
   */
  async forgetCards(userId: string): Promise<boolean> {
    const saved = await this.db
      .select()
      .from(bookings)
      .where(and(eq(bookings.organiserId, userId), isNotNull(bookings.customerId)));
    let left = saved.length;
    for (const booking of saved) {
      if (booking.paymentState === 'open') continue;
      const all = await this.db.select().from(payments).where(eq(payments.bookingId, booking.id)).orderBy(asc(payments.id));
      if (all.some((payment) => payment.status === 'pending')) continue;
      const [moving] = await this.db
        .select({ id: refunds.id })
        .from(refunds)
        .where(and(inArray(refunds.paymentId, [...all.map((payment) => payment.id), '']), eq(refunds.status, 'pending')))
        .limit(1);
      if (moving) continue;
      // Saved at the account that took the first payment, as in `collect`.
      const account = all.find((payment) => payment.status === 'paid')?.account;
      if (account) await this.providerOf(account).forgetCustomer(account, booking.customerId!);
      await this.db.update(bookings).set({ customerId: null, cardId: null }).where(eq(bookings.id, booking.id));
      left--;
    }
    return left === 0;
  }

  /** After the deadline a cancelled court still has to be paid for. */
  async collectAfterCancelling(tx: Transaction, booking: BookingRow): Promise<void> {
    if (booking.paymentState === 'open') {
      await tx.update(bookings).set({ paymentDueAt: new Date() }).where(eq(bookings.id, booking.id));
    }
  }

  /** Does right away what the change above made necessary. The regular check is the safety net. */
  followUp(bookingId: string): void {
    this.background.run('payment follow-up', async () => {
      const [booking] = await this.db.select().from(bookings).where(eq(bookings.id, bookingId));
      if (booking?.status === 'cancelled' || booking?.status === 'expired') await this.closeAll(bookingId);
      if (booking?.paymentState === 'open' && booking.paymentDueAt! <= new Date()) await this.collect(bookingId);
      const due = await this.db
        .select({ id: refunds.id })
        .from(refunds)
        .innerJoin(payments, eq(payments.id, refunds.paymentId))
        .where(and(eq(payments.bookingId, bookingId), eq(refunds.status, 'pending'), lte(refunds.nextAttemptAt, new Date())));
      for (const { id } of due) await this.sendRefund(id);
    });
  }

  // ---- What others see

  async view(userId: string, rows: { booking: BookingRow; capacity: number; entries: EntryRow[] }[]) {
    const ledgers = await loadLedgers(this.db, rows.map((row) => row.booking.id));
    return new Map(
      rows.map(({ booking, capacity, entries }) => {
        const ledger = ledgers.get(booking.id)!;
        const { paid, refunded, refundFailed } = ledger;
        const isOwed = booking.status === 'confirmed' || (booking.status === 'cancelled' && booking.paymentState !== 'settled');
        const payment: MatchPayment = {
          mode: booking.paymentMode,
          state: booking.paymentState,
          dueAt: booking.paymentDueAt?.toISOString() ?? null,
          paid,
          refunded,
          refundFailed,
          outstanding: booking.paymentMode !== 'club' && isOwed ? outstandingOf(booking, ledger) : 0,
          ...dues(booking, capacity, entries, ledger, userId),
        };
        return [booking.id, payment];
      }),
    );
  }

  async overdueBookingId(db: Db | Transaction, userId: string): Promise<string | null> {
    const [row] = await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(eq(bookings.organiserId, userId), eq(bookings.paymentState, 'overdue')))
      .limit(1);
    return row?.id ?? null;
  }

  // ---- For clubs

  /** For the club's cash register. */
  async receipts(ownerId: string, query: ReceiptsQuery): Promise<ReceiptsResponse> {
    return loadReceipts(this.db, await this.ownedClub(ownerId), query);
  }

  async forClub(ownerId: string): Promise<ClubPaymentsResponse> {
    const club = await this.ownedClub(ownerId);
    const rows = await this.db
      .select({ payment: payments, booking: bookings, court: courts, payer: users })
      .from(payments)
      .innerJoin(bookings, eq(bookings.id, payments.bookingId))
      .innerJoin(courts, eq(courts.id, bookings.courtId))
      .innerJoin(users, eq(users.id, payments.payerId))
      .where(
        and(
          eq(bookings.clubId, club.id),
          // A card that was refused only matters where the club is still waiting for money.
          or(eq(payments.status, 'paid'), and(eq(payments.status, 'failed'), eq(bookings.paymentState, 'overdue'))),
        ),
      )
      .orderBy(desc(payments.createdAt))
      .limit(100);
    const refundRows = await this.db
      .select()
      .from(refunds)
      .where(inArray(refunds.paymentId, [...rows.map((row) => row.payment.id), '']));
    // Only where money has to be returned or collected does the club still need to know who it was.
    const unsettled = rows.filter(
      ({ payment, payer }) =>
        payer.status === 'deleted' &&
        (payment.status === 'failed' || refundRows.some((refund) => refund.paymentId === payment.id && refund.status === 'failed')),
    );
    const kept = await keptNames(this.db, unsettled.map(({ payer }) => payer.id));
    const needsName = new Set(unsettled.map(({ payment }) => payment.id));
    return {
      provider: this.providers.mode,
      isConnected: !!club.paymentAccount && this.providers.of(club.paymentAccount) === this.providers.current,
      canCharge: this.takesOnline(club),
      payAtClub: club.payAtClub,
      payments: rows.map(({ payment, booking, court, payer }): ClubPayment => {
        const mine = refundRows.filter((refund) => refund.paymentId === payment.id);
        const { date, start } = bookingTime(booking, club.timezone);
        return {
          id: payment.id,
          kind: payment.kind,
          status: payment.status === 'failed' ? 'failed' : 'paid',
          amount: payment.amount,
          refunded: mine.reduce((total, refund) => total + (refund.status === 'failed' ? 0 : refund.amount), 0),
          refundFailed: mine.some((refund) => refund.status === 'failed'),
          payerName: (needsName.has(payment.id) && kept.get(payer.id)) || fullName(payer),
          createdAt: (payment.paidAt ?? payment.createdAt).toISOString(),
          booking: { date, start, courtName: court.name },
        };
      }),
    };
  }

  async setPayAtClub(ownerId: string, payAtClub: boolean): Promise<void> {
    const club = await this.ownedClub(ownerId);
    // Otherwise nobody could book any more.
    if (!payAtClub && !this.takesOnline(club)) throw new AppError(409, 'payment_unavailable');
    await this.db.update(clubs).set({ payAtClub }).where(eq(clubs.id, club.id));
  }

  /** Starts or continues the club's registration with the provider. */
  async connect(owner: UserRow): Promise<string> {
    const provider = this.providers.current;
    if (!provider) throw new AppError(409, 'payment_unavailable');
    const club = await this.ownedClub(owner.id);
    let account = club.paymentAccount;
    if (!account || this.providers.of(account) !== provider) {
      account = await provider.createAccount({ id: club.id, name: club.name, email: owner.email });
      await this.db.update(clubs).set({ paymentAccount: account, canCharge: false }).where(eq(clubs.id, club.id));
    }
    return provider.onboardingUrl(account);
  }

  async refreshClub(ownerId: string): Promise<void> {
    const { paymentAccount } = await this.ownedClub(ownerId);
    if (paymentAccount) await this.refreshAccount(paymentAccount);
  }

  async refreshAccount(account: string): Promise<void> {
    const provider = this.providers.of(account);
    if (!provider) return;
    await this.db.update(clubs).set({ canCharge: await provider.canCharge(account) }).where(eq(clubs.paymentAccount, account));
  }

  /** From the webhook: something about this page changed. */
  async checkSession(sessionId: string): Promise<void> {
    const [payment] = await this.db.select().from(payments).where(eq(payments.sessionId, sessionId));
    if (payment) await this.check(payment);
  }

  // ---- The regular check

  /**
   * Runs every few seconds and does whatever is due. Safe to run in several places
   * at once and after any interruption: each step looks at what is true now.
   */
  async tick(): Promise<void> {
    if (this.isTicking) return;
    this.isTicking = true;
    try {
      const now = new Date();
      await this.each('expired hold', () =>
        this.db
          .select({ id: bookings.id })
          .from(bookings)
          .where(and(eq(bookings.status, 'pending'), lte(bookings.holdUntil, now)))
          .limit(BATCH),
      (id) => this.endHold(id));
      await this.each('forgotten payment', () =>
        this.db
          .select({ id: payments.id })
          .from(payments)
          .where(
            and(
              eq(payments.status, 'pending'),
              // A saved card has no page that someone could still be on.
              or(eq(payments.kind, 'auto'), lt(payments.createdAt, new Date(now.getTime() - FORGOTTEN_AFTER_MS))),
              or(isNull(payments.nextAttemptAt), lte(payments.nextAttemptAt, now)),
            ),
          )
          .orderBy(asc(payments.createdAt))
          .limit(BATCH),
      (id) => this.checkById(id));
      await this.each('amount due', () =>
        this.db
          .select({ id: bookings.id })
          .from(bookings)
          .where(
            and(
              eq(bookings.paymentState, 'open'),
              lte(bookings.paymentDueAt, now),
              // Those waiting for their next attempt must not keep others out of the batch.
              notExists(
                this.db
                  .select({ id: payments.id })
                  .from(payments)
                  .where(and(eq(payments.bookingId, bookings.id), eq(payments.status, 'pending'), gt(payments.nextAttemptAt, now))),
              ),
            ),
          )
          .limit(BATCH),
      (id) => this.collect(id));
      await this.each('refund', () =>
        this.db
          .select({ id: refunds.id })
          .from(refunds)
          .where(and(eq(refunds.status, 'pending'), lte(refunds.nextAttemptAt, now)))
          .limit(BATCH),
      (id) => this.sendRefund(id));
      await this.each('reminder', () =>
        this.db
          .select({ id: bookings.id })
          .from(bookings)
          .where(
            and(
              eq(bookings.status, 'confirmed'),
              eq(bookings.paymentState, 'open'),
              isNull(bookings.remindedAt),
              gt(bookings.paymentDueAt, now),
              lte(bookings.paymentDueAt, new Date(now.getTime() + REMINDER_BEFORE_MS)),
              // Not right after booking: people have just read all this.
              lt(bookings.createdAt, new Date(now.getTime() - 6 * HOUR_MS)),
            ),
          )
          .limit(BATCH),
      (id) => this.remind(id));
    } finally {
      this.isTicking = false;
    }
  }

  /** One failure must not stop the others. */
  private async each(what: string, find: () => Promise<{ id: string }[]>, work: (id: string) => Promise<void>) {
    for (const { id } of await find()) {
      await work(id).catch((error: unknown) => this.log.error({ err: error, id }, `Payment check failed: ${what}`));
    }
  }

  private async endHold(bookingId: string): Promise<void> {
    const open = await this.openPayments(bookingId);
    for (const payment of open) await this.close(payment);
    // A crash between writing the booking and its payment page leaves nothing to close.
    if (open.length === 0) await transactionWithRetry(this.db, (tx) => this.expire(tx, bookingId));
  }

  /** Takes what is missing from the organiser's card. */
  private async collect(bookingId: string): Promise<void> {
    // Whoever is paying right now either makes it or is too late.
    await this.closeAll(bookingId);
    const paymentId = await transactionWithRetry(this.db, async (tx) => {
      const { booking, club } = await this.lock(tx, bookingId);
      if (booking.paymentState !== 'open' || booking.paymentDueAt! > new Date()) return null;
      const earlier = await tx.select().from(payments).where(eq(payments.bookingId, bookingId)).orderBy(asc(payments.id));
      // One at a time: until we know how the last one ended, there is no other.
      const started = earlier.find((payment) => payment.kind === 'auto' && payment.status === 'pending');
      if (started) return started.id;
      const amount = outstandingOf(booking, await loadLedger(tx, bookingId));
      if (amount < MIN_ONLINE_AMOUNT) {
        await tx.update(bookings).set({ paymentState: 'settled' }).where(eq(bookings.id, bookingId));
        return null;
      }
      // The card was saved at the account that took the first payment.
      // It was the organiser's, so the invoice is for the same buyer too.
      const { account, buyer } = earlier.find((payment) => payment.status === 'paid')!;
      const payerId = booking.organiserId!;
      return this.begin(tx, { bookingId, payerId, account, kind: 'auto', amount, buyer, description: describe(booking, club) });
    });
    this.changed(bookingId);
    if (!paymentId) return;
    // A page can have opened until the charge was written down; from then on none does.
    await this.closeAll(bookingId);
    await this.advanceCharge(paymentId);
  }

  // ---- Saved cards. A charge only ends when Stripe said how: never because we stopped asking.

  /**
   * The next step of a charge: send it, or only ask what became of it. It is only sent while
   * the booking owes it and Stripe would recognise a repetition.
   */
  private async advanceCharge(paymentId: string): Promise<void> {
    const [found] = await this.db.select({ bookingId: payments.bookingId }).from(payments).where(eq(payments.id, paymentId));
    const claimed = await transactionWithRetry(this.db, async (tx) => {
      const { booking, club } = await this.lock(tx, found!.bookingId);
      const [payment] = await tx.select().from(payments).where(eq(payments.id, paymentId)).for('update');
      const now = new Date();
      if (payment!.status !== 'pending' || (payment!.nextAttemptAt && payment!.nextAttemptAt > now)) return null;
      // Ours until then: no other check or server works on it meanwhile.
      await tx
        .update(payments)
        .set({ nextAttemptAt: new Date(now.getTime() + SETTLING_MS) })
        .where(eq(payments.id, paymentId));
      return {
        charge: { payment: payment!, booking, description: payment!.description ?? describe(booking, club) },
        owes: owesRest(booking, await loadLedger(tx, booking.id)),
      };
    });
    if (!claimed) return;
    const { charge, owes } = claimed;
    const { intentId, attempts, createdAt } = charge.payment;
    const canSend = !intentId && attempts < MAX_CHARGE_ATTEMPTS && createdAt.getTime() >= Date.now() - CHARGE_REPEATABLE_MS;
    if (owes && canSend) await this.sendCharge(charge);
    else await this.lookUpCharge(charge, owes);
  }

  private async sendCharge(charge: Charge): Promise<void> {
    const { payment, booking, description } = charge;
    const { customerId, cardId } = booking;
    let answer: ChargeAnswer = { status: 'refused' };
    try {
      const provider = this.providerOf(payment.account);
      if (customerId && cardId) {
        answer = await provider.chargeSavedCard({
          paymentId: payment.id,
          bookingId: booking.id,
          account: payment.account,
          amount: payment.amount,
          description,
          customerId,
          cardId,
        });
      }
    } catch (error) {
      // Not the card's fault, and perhaps it even went through: ask again later.
      await this.chargeUnanswered(charge, error);
      return;
    }
    if (answer.status !== 'mismatch') return this.chargeAnswered(charge, answer);
    this.log.error({ paymentId: payment.id }, 'Stripe saw another request with the id of this charge');
    // Nothing more is sent. What the earlier request did is looked up.
    const isSaved = await this.waitFor(payment, MAX_CHARGE_ATTEMPTS, SETTLING_MS);
    if (isSaved && payment.attempts < TELL_ADMINS_AFTER_ATTEMPTS) this.tellAdmins(charge, chargeStuckMail);
  }

  private async chargeUnanswered(charge: Charge, error: unknown): Promise<void> {
    const { payment } = charge;
    const attempts = payment.attempts + 1;
    this.log.error({ err: error, paymentId: payment.id, attempts }, 'Could not charge a saved card');
    const [current] = await this.db.select().from(bookings).where(eq(bookings.id, payment.bookingId));
    // After the last one, or when the club cancelled meanwhile, only the lookup follows: as soon as it can be believed.
    const isLookupNext = attempts >= MAX_CHARGE_ATTEMPTS || current?.paymentState !== 'open';
    const pause = isLookupNext ? SETTLING_MS : 2 ** attempts * MINUTE_MS;
    const isSaved = await this.waitFor(payment, attempts, pause);
    if (isSaved && attempts === TELL_ADMINS_AFTER_ATTEMPTS) this.tellAdmins(charge, chargeStuckMail);
  }

  private async lookUpCharge(charge: Charge, owes: boolean): Promise<void> {
    const { payment, booking } = charge;
    const { customerId } = booking;
    let state: ChargeState | null = null;
    try {
      const provider = this.providerOf(payment.account);
      // Without a customer nothing was ever sent.
      if (customerId) {
        state = await provider.findCharge({
          paymentId: payment.id,
          account: payment.account,
          customerId,
          intentId: payment.intentId,
          since: payment.createdAt,
        });
      }
    } catch (error) {
      // Not knowing is not a refusal: nobody is asked to pay what may have been taken.
      this.log.error({ err: error, paymentId: payment.id }, 'Could not find out what became of a charge');
      // Without an id this is the end of sending, and worth an email at once.
      const attempts = payment.intentId ? payment.attempts + 1 : Math.max(payment.attempts, MAX_CHARGE_ATTEMPTS) + 1;
      const isNews = payment.intentId ? attempts === TELL_ADMINS_AFTER_ATTEMPTS : payment.attempts <= MAX_CHARGE_ATTEMPTS;
      const isSaved = await this.waitFor(payment, attempts, lookupPause(attempts));
      if (isSaved && isNews) this.tellAdmins(charge, chargeUnknownMail);
      return;
    }
    if (state) return this.chargeAnswered(charge, state);
    this.log.error({ paymentId: payment.id, attempts: payment.attempts }, 'Stripe has no such charge, so it ends here');
    if ((await this.chargeEnded(charge)) && owes && payment.attempts < TELL_ADMINS_AFTER_ATTEMPTS) {
      this.tellAdmins(charge, chargeStuckMail);
    }
  }

  private async chargeAnswered(charge: Charge, state: ChargeState): Promise<void> {
    const { payment, booking } = charge;
    if (state.status === 'paid') {
      const { customerId, cardId } = booking;
      await this.settle(payment.id, { status: 'paid', intentId: state.intentId, customerId, cardId });
      return;
    }
    if (state.status === 'refused') {
      await this.chargeEnded(charge);
      return;
    }
    // From now on it is only read: sending again would get the same first answer.
    const attempts = payment.attempts + 1;
    const isNews =
      attempts === TELL_ADMINS_AFTER_ATTEMPTS ||
      (!payment.intentId && attempts > TELL_ADMINS_AFTER_ATTEMPTS && payment.attempts <= MAX_CHARGE_ATTEMPTS);
    const isSaved = await this.waitFor(payment, attempts, lookupPause(attempts), state.intentId);
    if (isSaved && isNews) this.tellAdmins(charge, chargeUnknownMail);
  }

  /** Returns whether it was this check that wrote it down. */
  private async waitFor(payment: PaymentRow, attempts: number, pause: number, intentId = payment.intentId): Promise<boolean> {
    const [updated] = await this.db
      .update(payments)
      .set({ attempts, intentId, nextAttemptAt: new Date(Date.now() + pause) })
      .where(and(eq(payments.id, payment.id), eq(payments.status, 'pending'), eq(payments.attempts, payment.attempts)));
    return updated.affectedRows > 0;
  }

  /**
   * No money was taken, and none will be. Where it is still owed, the organiser pays by hand.
   * Returns whether this ended it.
   */
  private async chargeEnded({ payment, booking }: Charge): Promise<boolean> {
    const result = await transactionWithRetry(this.db, async (tx) => {
      const { booking: current } = await this.lock(tx, booking.id);
      const isOwed = owesRest(current, await loadLedger(tx, booking.id));
      const [updated] = await tx
        .update(payments)
        .set({ status: isOwed ? 'failed' : 'expired' })
        .where(and(eq(payments.id, payment.id), eq(payments.status, 'pending')));
      if (updated.affectedRows === 0) return null;
      if (isOwed) await tx.update(bookings).set({ paymentState: 'overdue' }).where(eq(bookings.id, booking.id));
      return { isOwed };
    });
    if (!result) return false;
    if (result.isOwed) this.tellOrganiser(booking, 'payment_failed', payment.amount);
    this.changed(booking.id);
    return true;
  }

  private providerOf(account: string): PaymentProvider {
    const provider = this.providers.of(account);
    if (!provider) throw new Error(`No provider for account ${account}`);
    return provider;
  }

  private async sendRefund(refundId: string): Promise<void> {
    const [row] = await this.db
      .select({ refund: refunds, payment: payments })
      .from(refunds)
      .innerJoin(payments, eq(payments.id, refunds.paymentId))
      .where(eq(refunds.id, refundId));
    if (row?.refund.status !== 'pending') return;
    const { refund, payment } = row;
    const provider = this.providers.of(payment.account);
    try {
      if (!provider) throw new Error(`No provider for account ${payment.account}`);
      const isAccepted = await provider.refund({
        refundId,
        account: payment.account,
        intentId: payment.intentId!,
        amount: refund.amount,
      });
      if (!isAccepted) {
        await this.refundFailed(refundId, payment.account);
        return;
      }
      const [updated] = await this.db
        .update(refunds)
        .set({ status: 'done' })
        .where(and(eq(refunds.id, refundId), eq(refunds.status, 'pending')));
      // The player was told about a late payment when it arrived.
      if (updated.affectedRows === 0 || refund.isLate) return;
      const [booking] = await this.db.select().from(bookings).where(eq(bookings.id, payment.bookingId));
      await this.tell(booking!, payment.payerId, 'payment_refunded', refund.amount).catch((error: unknown) =>
        this.log.error({ err: error, refundId }, 'Could not announce a refund'),
      );
    } catch (error) {
      const attempts = refund.attempts + 1;
      // From a minute to about a day and a half: an empty balance fills up with the next payments.
      const wait = Math.min(2 ** attempts, 36 * 60) * MINUTE_MS;
      this.log.error({ err: error, refundId, attempts }, 'Refund failed');
      await this.db
        .update(refunds)
        .set({ attempts, nextAttemptAt: new Date(Date.now() + wait) })
        .where(eq(refunds.id, refundId));
      if (attempts >= MAX_REFUND_ATTEMPTS) await this.refundFailed(refundId, payment.account);
    }
  }

  /**
   * The money did not reach the card: Stripe kept refusing, or the player's bank sent it
   * back, up to a month later. Trying again does not help, so people have to sort it out.
   */
  async refundFailed(refundId: string, account: string): Promise<void> {
    const [row] = await this.db
      .select({ refund: refunds, payment: payments, booking: bookings })
      .from(refunds)
      .innerJoin(payments, eq(payments.id, refunds.paymentId))
      .innerJoin(bookings, eq(bookings.id, payments.bookingId))
      .where(eq(refunds.id, refundId));
    // Clubs can write any id on refunds in their own dashboard, so it must be their payment.
    if (row?.payment.account !== account) return;
    const [updated] = await this.db
      .update(refunds)
      .set({ status: 'failed' })
      .where(and(eq(refunds.id, refundId), ne(refunds.status, 'failed')));
    if (updated.affectedRows === 0) return;
    this.log.error({ refundId, paymentId: row.payment.id }, 'A refund did not reach the card');
    this.changed(row.booking.id);
    this.tellRefundFailed(row.booking, row.payment.payerId, row.refund.amount);
  }

  /**
   * A refund the club made in its own Stripe dashboard. It counts as the club lowering the
   * price: the player has that money back, nobody is charged for it later, and the invoice
   * shrinks or gets a credit note like after any refund.
   */
  async clubRefunded(account: string, refund: ProviderRefund): Promise<void> {
    // Ours come back as the same message, with our id on them.
    if (refund.ownId || refund.hasFailed || !refund.intentId) return;
    const [payment] = await this.db.select().from(payments).where(eq(payments.intentId, refund.intentId));
    // A club can refund anything on its own account: only payments made here, to that account, count.
    if (payment?.account !== account) return;
    const recorded = await transactionWithRetry(this.db, async (tx) => {
      const { booking } = await this.lock(tx, payment.bookingId);
      const [current] = await tx.select().from(payments).where(eq(payments.id, payment.id));
      if (current?.status !== 'paid') return null;
      // The same message can come more than once.
      const [known] = await tx.select({ id: refunds.id }).from(refunds).where(eq(refunds.providerRefundId, refund.id));
      if (known) return null;
      const earlier = await tx.select().from(refunds).where(eq(refunds.paymentId, payment.id));
      // Never more than is left, also when the club refunds what we are about to return.
      const amount = Math.min(refund.amount, current.amount - earlier.reduce((total, row) => total + row.amount, 0));
      if (amount <= 0) return null;
      await tx
        .insert(refunds)
        .values({ paymentId: payment.id, amount, status: 'done', byClub: true, providerRefundId: refund.id });
      return { booking, amount };
    });
    if (!recorded) return;
    this.changed(payment.bookingId);
    await this.tell(recorded.booking, payment.payerId, 'payment_refunded', recorded.amount).catch((error: unknown) =>
      this.log.error({ err: error, paymentId: payment.id }, 'Could not announce a refund'),
    );
  }

  /** Stripe says a refund did not reach the card: one of ours, or one the club made in its dashboard. */
  async providerRefundFailed(account: string, refund: ProviderRefund): Promise<void> {
    if (!refund.hasFailed) return;
    let refundId = refund.ownId;
    if (!refundId) {
      const [row] = await this.db.select({ id: refunds.id }).from(refunds).where(eq(refunds.providerRefundId, refund.id));
      refundId = row?.id ?? null;
    }
    if (refundId) await this.refundFailed(refundId, account);
  }

  /** Once, a day before the deadline, to whoever has not paid and to the organiser. */
  private async remind(bookingId: string): Promise<void> {
    const todo = await transactionWithRetry(this.db, async (tx) => {
      const { booking, capacity } = await this.lock(tx, bookingId);
      if (booking.remindedAt) return null;
      await tx.update(bookings).set({ remindedAt: new Date() }).where(eq(bookings.id, bookingId));
      const entries = await tx.select().from(bookingPlayers).where(eq(bookingPlayers.bookingId, bookingId));
      const ledger = await loadLedger(tx, bookingId);
      const people = entries.flatMap(({ userId, status }) => {
        if (!userId || status !== 'joined') return [];
        const { myShare, rest } = dues(booking, capacity, entries, ledger, userId);
        const amount = myShare || rest;
        return amount > 0 ? [{ userId, amount }] : [];
      });
      return { booking, people };
    });
    for (const { userId, amount } of todo?.people ?? []) {
      await this.tell(todo!.booking, userId, 'payment_reminder', amount);
    }
  }

  // ---- Finding out how a payment ended

  private async checkById(paymentId: string): Promise<void> {
    const [payment] = await this.db.select().from(payments).where(eq(payments.id, paymentId));
    if (payment?.status !== 'pending') return;
    if (payment.kind === 'auto') await this.advanceCharge(paymentId);
    else await this.check(payment);
  }

  private async check(payment: PaymentRow): Promise<void> {
    // A saved card has no page. Calling it expired for that would let the app charge it a second time.
    if (payment.kind === 'auto') return;
    const provider = this.providers.of(payment.account);
    const state: CheckoutState =
      provider && payment.sessionId
        ? await provider.getCheckout(payment.account, payment.sessionId)
        : { status: isRecent(payment) ? 'open' : 'expired' };
    await this.settle(payment.id, state, !payment.sessionId);
  }

  private async close(payment: PaymentRow): Promise<void> {
    const provider = this.providers.of(payment.account);
    const state: CheckoutState =
      provider && payment.sessionId
        ? await provider.closeCheckout(payment.account, payment.sessionId)
        : { status: 'expired' };
    await this.settle(payment.id, state, !payment.sessionId);
    if (payment.sessionId) return;
    // Its page was saved after we looked: that one has to be closed at the provider.
    const [current] = await this.db.select().from(payments).where(eq(payments.id, payment.id));
    if (current?.status === 'pending' && current.sessionId) await this.close(current);
  }

  private openPayments(bookingId: string): Promise<PaymentRow[]> {
    return this.db
      .select()
      .from(payments)
      .where(and(eq(payments.bookingId, bookingId), eq(payments.status, 'pending'), ne(payments.kind, 'auto')));
  }

  private async closeAll(bookingId: string): Promise<void> {
    for (const payment of await this.openPayments(bookingId)) await this.close(payment);
  }

  /**
   * The one place where a payment becomes paid. Repeating it changes nothing.
   * Money for a payment that was given up is recorded and goes back in full.
   *
   * `sawNoPage`: the state was decided without asking the provider, because there was no page to ask about.
   */
  private async settle(paymentId: string, state: CheckoutState, sawNoPage = false): Promise<void> {
    if (state.status === 'open') return;
    const success = state.status === 'paid' ? state : null;
    const [found] = await this.db.select().from(payments).where(eq(payments.id, paymentId));
    const result = await transactionWithRetry(this.db, async (tx) => {
      const { booking } = await this.lock(tx, found!.bookingId);
      const [payment] = await tx.select().from(payments).where(eq(payments.id, paymentId)).for('update');
      if (payment!.status === 'paid') return null;
      const isLate = payment!.status !== 'pending';
      if (!success) {
        // Given up already, or there is a page by now, which may be getting paid.
        if (isLate || (sawNoPage && payment!.sessionId)) return null;
        await tx.update(payments).set({ status: 'expired' }).where(eq(payments.id, paymentId));
        if (booking.status === 'pending') await this.expire(tx, booking.id);
        return { booking, isConfirmed: false, isLate };
      }
      const owed = outstandingOf(booking, await loadLedger(tx, booking.id));
      await tx
        .update(payments)
        .set({ status: 'paid', intentId: success.intentId, paidAt: new Date() })
        .where(eq(payments.id, paymentId));
      const paid = { ...payment!, intentId: success.intentId };
      if (isLate) {
        await this.refund(tx, paid, paid.amount, true);
        return { booking, isConfirmed: false, isLate };
      }
      if (booking.status === 'pending') {
        await this.confirm(tx, booking, paid, success);
        return { booking: { ...booking, status: 'confirmed' as const }, isConfirmed: true, isLate };
      }
      await this.credit(tx, booking, paid, owed);
      return { booking, isConfirmed: false, isLate };
    });
    if (!result) return;
    if (result.isLate) {
      // Before the refund is sent, so that "it failed" cannot come first.
      await this.tell(result.booking, found!.payerId, 'payment_late', found!.amount).catch((error: unknown) =>
        this.log.error({ err: error, paymentId }, 'Could not announce a late payment'),
      );
    }
    if (result.isConfirmed) this.events?.onConfirmed(result.booking);
    this.changed(result.booking.id);
    this.followUp(result.booking.id);
    // Not when the club cancelled meanwhile: then all of it goes back.
    if (found!.kind === 'auto' && success && !result.isLate && result.booking.paymentState === 'open') {
      this.tellOrganiser(result.booking, 'payment_charged', found!.amount);
    }
  }

  private async confirm(
    tx: Transaction,
    booking: BookingRow,
    payment: PaymentRow,
    state: Extract<CheckoutState, { status: 'paid' }>,
  ): Promise<void> {
    const isSplit = booking.paymentMode === 'split';
    await tx
      .update(bookings)
      .set({
        status: 'confirmed',
        holdUntil: null,
        paymentState: isSplit ? 'open' : 'settled',
        ...(isSplit && {
          customerId: state.customerId,
          cardId: state.cardId,
          // Again, from now: the deadline can have passed while they were paying.
          paymentDueAt: paymentDueAt(booking.freeCancelUntil!, booking.startsAt, new Date()),
        }),
      })
      .where(eq(bookings.id, booking.id));
    await this.markPaid(tx, booking.id, payment);
    await this.events?.onConfirm(tx, booking);
  }

  /** A payment for a booking that already exists, or no longer does. */
  private async credit(tx: Transaction, booking: BookingRow, payment: PaymentRow, owed: number) {
    const isDue = booking.status === 'confirmed' || (booking.status === 'cancelled' && booking.paymentState !== 'settled');
    const isOrganisers = payment.kind === 'rest' || payment.kind === 'auto';
    const isWelcome =
      isDue && (isOrganisers || (booking.status === 'confirmed' && (await this.markPaid(tx, booking.id, payment))));
    // Too late, no longer in the match, or someone else was faster: what is not owed goes back.
    const excess = isWelcome ? Math.max(0, payment.amount - owed) : payment.amount;
    if (excess > 0) {
      await this.refund(tx, payment, excess);
      if (excess === payment.amount) {
        await tx.update(bookingPlayers).set({ paymentId: null }).where(eq(bookingPlayers.paymentId, payment.id));
      }
    }
    const isCovered = outstandingOf(booking, await loadLedger(tx, booking.id)) === 0;
    const isPastDue = booking.paymentState === 'overdue' || (booking.paymentDueAt !== null && booking.paymentDueAt <= new Date());
    if (isDue && isCovered && isPastDue) {
      await tx.update(bookings).set({ paymentState: 'settled' }).where(eq(bookings.id, booking.id));
    }
  }

  /** Returns whether the payer is in the match and had not paid yet. */
  private async markPaid(tx: Transaction, bookingId: string, payment: PaymentRow): Promise<boolean> {
    const [updated] = await tx
      .update(bookingPlayers)
      .set({ paymentId: payment.id })
      .where(
        and(
          eq(bookingPlayers.bookingId, bookingId),
          eq(bookingPlayers.userId, payment.payerId),
          eq(bookingPlayers.status, 'joined'),
          isNull(bookingPlayers.paymentId),
        ),
      );
    return updated.affectedRows > 0;
  }

  private async refund(tx: Transaction, payment: PaymentRow, amount: number, isLate = false): Promise<void> {
    const earlier = await tx.select().from(refunds).where(eq(refunds.paymentId, payment.id));
    const left = payment.amount - earlier.reduce((total, refund) => total + refund.amount, 0);
    const back = Math.min(amount, left);
    if (back > 0) await tx.insert(refunds).values({ paymentId: payment.id, amount: back, isLate });
  }

  private async expire(tx: Transaction, bookingId: string): Promise<void> {
    const { booking } = await this.lock(tx, bookingId);
    if (booking.status !== 'pending') return;
    await tx.delete(bookingSlots).where(eq(bookingSlots.bookingId, bookingId));
    await tx.update(bookings).set({ status: 'expired', holdUntil: null }).where(eq(bookings.id, bookingId));
  }

  private async lock(tx: Transaction, bookingId: string) {
    const [booking] = await tx.select().from(bookings).where(eq(bookings.id, bookingId)).for('update');
    if (booking?.kind !== 'player') throw notFound();
    const [place] = await tx
      .select({ club: clubs, court: courts })
      .from(courts)
      .innerJoin(clubs, eq(clubs.id, courts.clubId))
      .where(eq(courts.id, booking.courtId));
    return { booking, club: place!.club, capacity: matchCapacity(place!.court.type) };
  }

  private async ownedClub(ownerId: string): Promise<ClubRow> {
    const [club] = await this.db.select().from(clubs).where(eq(clubs.ownerId, ownerId));
    if (!club) throw notFound();
    return club;
  }

  // ---- Telling people

  private changed(bookingId: string): void {
    this.background.run('payment changed', async () => {
      const entries = await this.db.select().from(bookingPlayers).where(eq(bookingPlayers.bookingId, bookingId));
      const people = entries.flatMap((entry) => (entry.userId && entry.status === 'joined' ? entry.userId : []));
      this.realtime.send(people, 'match', bookingId);
    });
  }

  private tellOrganiser(booking: BookingRow, type: 'payment_charged' | 'payment_failed', amount: number): void {
    this.background.run(type, () => this.tell(booking, booking.organiserId!, type, amount));
  }

  private admins(): Promise<UserRow[]> {
    return this.db
      .select()
      .from(users)
      .where(and(eq(users.role, 'admin'), eq(users.status, 'active')));
  }

  private tellRefundFailed(booking: BookingRow, payerId: string, amount: number): void {
    this.background.run('refund failed', async () => {
      const data = await loadMailData(this.db, booking.id);
      const [payer] = await this.db.select().from(users).where(eq(users.id, payerId));
      const [place] = await this.db.select().from(clubs).where(eq(clubs.id, booking.clubId));
      if (!data || !payer || !place) return;
      const { date, start } = bookingTime(booking, data.timezone);
      await this.notifications.send([payerId], 'payment_refund_failed', {
        match: { id: booking.id, clubName: data.club, date, start },
        amount,
      });
      const owners = place.ownerId ? await this.db.select().from(users).where(eq(users.id, place.ownerId)) : [];
      const details = { ...data, amount, dueAt: null, isOrganiser: booking.organiserId === payerId };
      const isDeleted = payer.status === 'deleted';
      const name = isDeleted ? (await keptNames(this.db, [payerId])).get(payerId) : fullName(payer);
      const about = { payer: name ?? '', phone: place.phone };
      if (isDeleted) await tellDeletedPlayer({ db: this.db, mailer: this.mailer, config: this.config }, payerId, booking.id, amount, { kind: 'refund_failed' });
      const { APP_URL } = this.config;
      const mails = [
        ...(isDeleted ? [] : [payer]).map((user) => ({ user, reader: 'player' as const, link: `${APP_URL}/bookings/${booking.id}` })),
        ...owners.map((user) => ({ user, reader: 'club' as const, link: `${APP_URL}/club/payments` })),
        ...(await this.admins()).map((user) => ({ user, reader: 'admin' as const, link: `${APP_URL}/admin/clubs/${place.id}` })),
      ];
      for (const { user, reader, link } of mails) {
        await this.mailer.send({ to: user.email, ...refundFailedMail(user.locale, user.firstName, details, link, reader, about) });
      }
    });
  }

  /** Usually a problem with our own access to Stripe, which nobody else can solve. */
  private tellAdmins({ payment, booking }: Charge, make: typeof chargeStuckMail): void {
    this.background.run('charge stuck email', async () => {
      const data = await loadMailData(this.db, booking.id);
      if (!data) return;
      const details = { ...data, amount: payment.amount, dueAt: booking.paymentDueAt, isOrganiser: false };
      for (const admin of await this.admins()) {
        const mail = make(admin.locale, admin.firstName, details, payment.id);
        await this.mailer.send({ to: admin.email, ...mail });
      }
    });
  }

  private async tell(
    booking: BookingRow,
    userId: string,
    type: Exclude<Extract<NotificationType, `payment_${string}`>, 'payment_refund_failed'>,
    amount: number,
  ): Promise<void> {
    const data = await loadMailData(this.db, booking.id);
    const [user] = await this.db.select().from(users).where(eq(users.id, userId));
    if (!data || !user) return;
    if (user.status === 'deleted') {
      const kind = type === 'payment_charged' ? 'charged' : type === 'payment_failed' ? 'charge_failed' : null;
      if (kind) await tellDeletedPlayer({ db: this.db, mailer: this.mailer, config: this.config }, userId, booking.id, amount, { kind });
      return;
    }
    const { date, start } = bookingTime(booking, data.timezone);
    await this.notifications.send([userId], type, {
      match: { id: booking.id, clubName: data.club, date, start },
      amount,
    });
    // Only in the app. For cancellations the emails already say that money comes back.
    if (type === 'payment_refunded' || type === 'payment_late') return;
    const make = {
      payment_charged: paymentChargedMail,
      payment_failed: paymentFailedMail,
      payment_reminder: paymentReminderMail,
    }[type];
    const details = { ...data, amount, dueAt: booking.paymentDueAt, isOrganiser: booking.organiserId === userId };
    const link = `${this.config.APP_URL}/bookings/${booking.id}`;
    await this.mailer.send({ to: user.email, ...make(user.locale, user.firstName, details, link) });
  }
}

/** When a court is given back if nobody has paid. */
export const holdUntil = (now: Date) => new Date(now.getTime() + HOLD_MINUTES * MINUTE_MS);

const isBeingCreated = (payment: PaymentRow) =>
  !payment.sessionId && payment.createdAt.getTime() > Date.now() - CREATING_PAGE_MS;

const isRecent = (payment: PaymentRow) => payment.createdAt.getTime() > Date.now() - 25 * MINUTE_MS;

const lookupPause = (attempts: number) => Math.min(2 ** attempts, LOOKUP_EVERY_MINUTES) * MINUTE_MS;

function describe(booking: BookingRow, club: ClubRow): string {
  const { date, minute } = toLocal(booking.startsAt, club.timezone);
  return `Padel, ${club.name}, ${date.split('-').reverse().join('.')} ${formatTime(minute)}`;
}

/** What one person can pay right now. */
function dues(
  booking: BookingRow,
  capacity: number,
  entries: EntryRow[],
  ledger: Ledger,
  userId: string,
): { myShare: number; rest: number } {
  const nothing = { myShare: 0, rest: 0 };
  if (booking.paymentMode !== 'split' || !booking.paymentState || booking.paymentState === 'settled') return nothing;
  const owed = outstandingOf(booking, ledger);
  const isOrganiser = booking.organiserId === userId;
  const rest = isOrganiser ? owed : 0;
  const mine = entries.find((entry) => entry.userId === userId && entry.status === 'joined');
  const canStillPay = booking.status === 'confirmed' && booking.paymentState === 'open' && booking.paymentDueAt! > new Date();
  if (!mine || mine.paymentId || !canStillPay) return { myShare: 0, rest };
  const share = (isOrganiser ? organiserShareOf : shareOf)(booking.price ?? 0, capacity);
  return { myShare: Math.min(share, owed), rest };
}
