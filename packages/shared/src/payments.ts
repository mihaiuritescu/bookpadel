import { z } from 'zod';
import { BILL_TO } from './invoices.ts';
import { daysBetween } from './time.ts';

/** Pay at the club, everything online now, or each player their part. */
export const PAYMENT_MODES = ['split', 'full', 'club'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

/**
 * Only for split payments. `open`: people can still pay or leave with a refund.
 * `settled`: nothing more is owed. `overdue`: the organiser's card was refused.
 */
export const PAYMENT_STATES = ['open', 'settled', 'overdue'] as const;
export type PaymentState = (typeof PAYMENT_STATES)[number];

/** Stripe does not take less than 2 lei. */
export const MIN_ONLINE_AMOUNT = 200;
/** How long a court is kept while someone pays. */
export const HOLD_MINUTES = 10;

/** One player's part. Bani that cannot be divided go to the organiser. */
export const shareOf = (price: number, capacity: number) => Math.floor(price / capacity);
export const organiserShareOf = (price: number, capacity: number) => price - shareOf(price, capacity) * (capacity - 1);

/** The ways a booking can be paid for, the best one for a group first. */
export function paymentOptions(input: {
  price: number;
  capacity: number;
  online: boolean;
  atClub: boolean;
}): PaymentMode[] {
  const { price, capacity, online, atClub } = input;
  return PAYMENT_MODES.filter((mode) => {
    if (mode === 'club') return atClub;
    return online && (mode === 'full' ? price : shareOf(price, capacity)) >= MIN_ONLINE_AMOUNT;
  });
}

/**
 * When the organiser pays for whoever has not: at the free-cancellation deadline,
 * or at the start of the match when that deadline has already passed.
 */
export const paymentDueAt = (freeCancelUntil: Date, startsAt: Date, now: Date) =>
  freeCancelUntil > now ? freeCancelUntil : startsAt;

/** What people in a match see about the money. All amounts are in bani. */
export interface MatchPayment {
  mode: PaymentMode;
  state: PaymentState | null;
  dueAt: string | null;
  /** Received and not given back. */
  paid: number;
  /** Given back or on its way. */
  refunded: number;
  /** Owed back, but it did not reach the card. The club returns it another way. */
  refundFailed: number;
  outstanding: number;
  /** What I can pay for myself right now; 0 when there is nothing. */
  myShare: number;
  /** What the organiser can pay for everyone else right now. */
  rest: number;
}

export const payBookingSchema = z.object({ what: z.enum(['share', 'rest']), billTo: z.enum(BILL_TO).default('none') });

export interface CheckoutResponse {
  /** Where to send the browser to pay. */
  url: string;
}

export const clubPaymentSettingsSchema = z.object({ payAtClub: z.boolean() });

export const PAYMENT_KINDS = ['full', 'share', 'rest', 'auto'] as const;
export type PaymentKind = (typeof PAYMENT_KINDS)[number];
export const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'expired'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export const REFUND_STATUSES = ['pending', 'done', 'failed'] as const;

/**
 * How one payment ended, for whoever comes back from paying it. `late`: it arrived after it
 * was given up and goes back. `returned`: all of it goes back for another reason.
 */
export interface PaymentOutcome {
  status: PaymentStatus | 'late' | 'returned';
  amount: number;
}

export interface ClubPayment {
  id: string;
  kind: PaymentKind;
  status: Extract<PaymentStatus, 'paid' | 'failed'>;
  amount: number;
  refunded: number;
  /** Stripe kept refusing it, for example because the balance is too low, or the bank sent the money back. */
  refundFailed: boolean;
  payerName: string;
  createdAt: string;
  booking: { date: string; start: number; courtName: string };
}

export interface ClubPaymentsResponse {
  /** `off`: this server has no way to take online payments. */
  provider: 'stripe' | 'simulated' | 'off';
  isConnected: boolean;
  /** Stripe has everything it needs, so players can pay online. */
  canCharge: boolean;
  payAtClub: boolean;
  payments: ClubPayment[];
}

/** A quarter: enough for any declaration, small enough to answer quickly. */
export const RECEIPTS_MAX_DAYS = 92;

export const receiptsQuerySchema = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine(({ from, to }) => from <= to && daysBetween(from, to) < RECEIPTS_MAX_DAYS, { message: 'invalid', path: ['to'] });
export type ReceiptsQuery = z.infer<typeof receiptsQuerySchema>;

/** Money that moved online, for the club's cash register. */
export interface ReceiptLine {
  kind: 'payment' | 'refund';
  /** On the club's clock. */
  time: string;
  payerName: string;
  amount: number;
  /** The player asked for an invoice for this payment. */
  hasInvoiceRequest: boolean;
  booking: { date: string; start: number; courtName: string };
  /** Stripe's id of the payment, to find it in the club's dashboard. */
  reference: string | null;
}

/** Payments with an invoice request are counted apart, until an accountant says how to record them. */
export interface ReceiptTotals {
  paid: number;
  paidWithInvoice: number;
  refunded: number;
  refundedWithInvoice: number;
}

export interface ReceiptDay {
  date: string;
  lines: ReceiptLine[];
  totals: ReceiptTotals;
}

export interface ReceiptsResponse {
  days: ReceiptDay[];
  totals: ReceiptTotals;
}

/** The pretend payment page, used until there is a Stripe key. */
export const SIMULATED_CARDS = ['works', 'fails_later', 'refused'] as const;
export const simulatedPaymentSchema = z.object({ card: z.enum(SIMULATED_CARDS) });
export type SimulatedCard = (typeof SIMULATED_CARDS)[number];
export interface SimulatedCheckout {
  amount: number;
  description: string;
  savesCard: boolean;
  successUrl: string;
  cancelUrl: string;
}
