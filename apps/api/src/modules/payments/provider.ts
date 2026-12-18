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

/** How a charge to a saved card stands. `processing`: it can still go either way. */
export type ChargeState = { status: 'paid' | 'processing'; intentId: string } | { status: 'refused' };

/** `mismatch`: an earlier request with the same id had other content, and may have taken the money. */
export type ChargeAnswer = ChargeState | { status: 'mismatch' };

/** What is known about a charge that may exist. */
export interface ChargeLookup {
  paymentId: string;
  account: string;
  customerId: string;
  /** Known when the provider has answered before. */
  intentId: string | null;
  /** It cannot be older. */
  since: Date;
}

export interface SavedCardCharge {
  paymentId: string;
  bookingId: string;
  account: string;
  amount: number;
  description: string;
  customerId: string;
  cardId: string;
}

/** A refund as the provider knows it, also one the club made in its own dashboard. */
export interface ProviderRefund {
  id: string;
  intentId: string | null;
  amount: number;
  /** Ours, from what we wrote on it. Empty for one the club made itself. */
  ownId: string | null;
  hasFailed: boolean;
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
  chargeSavedCard(charge: SavedCardCharge): Promise<ChargeAnswer>;
  /** What became of a charge, without sending it again. Null when there is none. */
  findCharge(lookup: ChargeLookup): Promise<ChargeState | null>;
  /** Deletes a saved customer and with it the card. Also fine when it is gone already. */
  forgetCustomer(account: string, customerId: string): Promise<void>;
  /** False when it cannot be done at all. True can still turn into a failure weeks later. */
  refund(refund: { refundId: string; account: string; intentId: string; amount: number }): Promise<boolean>;
}
