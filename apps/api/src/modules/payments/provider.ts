import type { Locale } from '@bookpadel/shared';

export interface CheckoutInput {
  /** Also makes the request repeatable: asking twice gives the same page. */
  paymentId: string;
  bookingId: string;
  account: string;
  amount: number;
  description: string;
  email: string;
  locale: Locale;
  /** Keeps the card, so the rest can be taken later without the person being there. */
  saveCard: boolean;
  successUrl: string;
  cancelUrl: string;
}

export type CheckoutState =
  | { status: 'open' | 'expired' }
  | { status: 'paid'; intentId: string; customerId: string | null; cardId: string | null };

export interface SavedCardCharge {
  paymentId: string;
  bookingId: string;
  account: string;
  amount: number;
  description: string;
  customerId: string;
  cardId: string;
}

/**
 * Everything the app needs from a company that handles cards. Methods throw when
 * the answer is unknown, for example without a connection: the caller tries again
 * later with the same ids, which cannot charge or refund twice.
 */
export interface PaymentProvider {
  createAccount(club: { id: string; name: string; email: string }): Promise<string>;
  /** Where the club fills in its details. */
  onboardingUrl(account: string): Promise<string>;
  canCharge(account: string): Promise<boolean>;
  createCheckout(input: CheckoutInput): Promise<{ sessionId: string; url: string }>;
  getCheckout(account: string, sessionId: string): Promise<CheckoutState>;
  /** Closes the page if nobody paid yet, and says how it ended. */
  closeCheckout(account: string, sessionId: string): Promise<CheckoutState>;
  /** Null when the card was refused. */
  chargeSavedCard(charge: SavedCardCharge): Promise<{ intentId: string } | null>;
  /** False when it cannot be done at all. True can still turn into a failure weeks later. */
  refund(refund: { refundId: string; account: string; intentId: string; amount: number }): Promise<boolean>;
}
