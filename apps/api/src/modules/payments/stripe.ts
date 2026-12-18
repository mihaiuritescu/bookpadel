import Stripe from 'stripe';
import type {
  ChargeAnswer,
  ChargeLookup,
  ChargeState,
  CheckoutInput,
  CheckoutState,
  PaymentProvider,
  ProviderRefund,
  SavedCardCharge,
} from './provider.ts';

/** Stripe does not allow less. Holds that end sooner close the page themselves. */
const SESSION_MINUTES = 31;
/** Our clock and Stripe's need not agree. */
const LOOKUP_MARGIN_SECONDS = 60 * 60;

/**
 * Stripe Connect with direct charges: every request runs on the club's own
 * account, which receives the money and pays Stripe's fees.
 */
export class StripeProvider implements PaymentProvider {
  private readonly stripe: Stripe;

  constructor(
    secretKey: string,
    private readonly appUrl: string,
    apiUrl?: string,
  ) {
    const custom = apiUrl ? new URL(apiUrl) : null;
    this.stripe = new Stripe(secretKey, {
      maxNetworkRetries: 2,
      timeout: 20_000,
      appInfo: { name: 'BookPadel' },
      ...(custom && { host: custom.hostname, port: Number(custom.port), protocol: 'http' as const }),
    });
  }

  async createAccount(club: { id: string; name: string; email: string }): Promise<string> {
    const key = `account-v2-${club.id}`;
    try {
      return await this.createAccountOnce(club, key);
    } catch (error) {
      // Stripe remembers a key for 30 days and refuses it when the content is different, for
      // example after the club changed its name. An account made by the earlier request was
      // never saved, so nobody has used it.
      if (!(error instanceof Stripe.errors.StripeIdempotencyError)) throw error;
      return this.createAccountOnce(club, `${key}-${Date.now()}`);
    }
  }

  private async createAccountOnce(club: { id: string; name: string; email: string }, idempotencyKey: string): Promise<string> {
    const account = await this.stripe.v2.core.accounts.create(
      {
        contact_email: club.email,
        display_name: club.name,
        dashboard: 'full',
        // Company or sole trader is left out: Stripe asks the club.
        identity: { country: 'ro' },
        // The club is the seller, which is all that direct charges need.
        configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
        defaults: { responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' } },
        metadata: { clubId: club.id },
      },
      { idempotencyKey },
    );
    return account.id;
  }

  async onboardingUrl(account: string): Promise<string> {
    const page = `${this.appUrl}/club/payments?returned=1`;
    const link = await this.stripe.v2.core.accountLinks.create({
      account,
      use_case: { type: 'account_onboarding', account_onboarding: { return_url: page, refresh_url: page } },
    });
    return link.url;
  }

  async canCharge(account: string): Promise<boolean> {
    // Stripe leaves the configuration out of the answer unless it is asked for.
    const { configuration } = await this.stripe.v2.core.accounts.retrieve(account, { include: ['configuration.merchant'] });
    return configuration?.merchant?.capabilities?.card_payments?.status === 'active';
  }

  async createCheckout(input: CheckoutInput): Promise<{ sessionId: string; url: string }> {
    const metadata = { paymentId: input.paymentId, bookingId: input.bookingId };
    const session = await this.stripe.checkout.sessions.create(
      {
        mode: 'payment',
        // Cards and the wallets built on them: they answer at once, and a court cannot wait for a bank transfer.
        allowed_payment_method_types: ['card'],
        line_items: [
          {
            quantity: 1,
            price_data: { currency: 'ron', unit_amount: input.amount, product_data: { name: input.description } },
          },
        ],
        payment_intent_data: {
          description: input.description,
          metadata,
          ...(input.saveCard && { setup_future_usage: 'off_session' as const }),
        },
        ...(input.saveCard && { customer_creation: 'always' as const }),
        customer_email: input.email,
        locale: input.locale,
        client_reference_id: input.paymentId,
        metadata,
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        expires_at: Math.floor(Date.now() / 1000) + SESSION_MINUTES * 60,
      },
      { stripeAccount: input.account },
    );
    return { sessionId: session.id, url: session.url! };
  }

  async getCheckout(account: string, sessionId: string): Promise<CheckoutState> {
    const session = await this.stripe.checkout.sessions.retrieve(
      sessionId,
      { expand: ['payment_intent'] },
      { stripeAccount: account },
    );
    return toState(session);
  }

  async closeCheckout(account: string, sessionId: string): Promise<CheckoutState> {
    try {
      await this.stripe.checkout.sessions.expire(sessionId, {}, { stripeAccount: account });
    } catch (error) {
      // Not open any more: paid or expired a moment ago. What it is now decides.
      if (!(error instanceof Stripe.errors.StripeInvalidRequestError)) throw error;
    }
    return this.getCheckout(account, sessionId);
  }

  async chargeSavedCard(charge: SavedCardCharge): Promise<ChargeAnswer> {
    try {
      const intent = await this.stripe.paymentIntents.create(
        {
          amount: charge.amount,
          currency: 'ron',
          customer: charge.customerId,
          payment_method: charge.cardId,
          automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
          description: charge.description,
          metadata: { paymentId: charge.paymentId, bookingId: charge.bookingId },
          off_session: true,
          confirm: true,
        },
        { stripeAccount: charge.account, idempotencyKey: `charge-${charge.paymentId}` },
      );
      return toChargeState(intent);
    } catch (error) {
      // Refused, or the bank wants the person to confirm, who is not here.
      if (error instanceof Stripe.errors.StripeCardError) return { status: 'refused' };
      // Unlike for accounts, another key is no way out: the earlier request may have taken the money.
      if (error instanceof Stripe.errors.StripeIdempotencyError) return { status: 'mismatch' };
      throw error;
    }
  }

  async findCharge({ paymentId, account, customerId, intentId, since }: ChargeLookup): Promise<ChargeState | null> {
    const options = { stripeAccount: account };
    if (intentId) return toChargeState(await this.stripe.paymentIntents.retrieve(intentId, {}, options));
    const gte = Math.floor(since.getTime() / 1000) - LOOKUP_MARGIN_SECONDS;
    let found: ChargeState | null = null;
    // Listed, not searched: Stripe's search can be up to an hour behind.
    for await (const intent of this.stripe.paymentIntents.list({ customer: customerId, created: { gte }, limit: 100 }, options)) {
      if (intent.metadata.paymentId !== paymentId) continue;
      const state = toChargeState(intent);
      if (state.status === 'paid') return state;
      if (found?.status !== 'processing') found = state;
    }
    return found;
  }

  /**
   * Not redaction: redacted payments can no longer be refunded and lose every dispute.
   * The key needs write access to Customers for this.
   */
  async forgetCustomer(account: string, customerId: string): Promise<void> {
    try {
      await this.stripe.customers.del(customerId, {}, { stripeAccount: account });
    } catch (error) {
      if (!(error instanceof Stripe.errors.StripeInvalidRequestError && error.code === 'resource_missing')) throw error;
    }
  }

  async refund(refund: { refundId: string; account: string; intentId: string; amount: number }): Promise<boolean> {
    try {
      const { status } = await this.stripe.refunds.create(
        { payment_intent: refund.intentId, amount: refund.amount, metadata: { refundId: refund.refundId } },
        { stripeAccount: refund.account, idempotencyKey: `refund-${refund.refundId}` },
      );
      return !hasFailed(status);
    } catch (error) {
      // The club was faster, in its own Stripe dashboard.
      if (error instanceof Stripe.errors.StripeError && error.code === 'charge_already_refunded') return true;
      throw error;
    }
  }

  /** A message about a refund is only a hint: this is what Stripe really has. */
  async readRefund(account: string, stripeRefundId: string): Promise<ProviderRefund> {
    const refund = await this.stripe.refunds.retrieve(stripeRefundId, {}, { stripeAccount: account });
    return {
      id: refund.id,
      intentId: idOf(refund.payment_intent),
      amount: refund.amount,
      ownId: refund.metadata?.refundId ?? null,
      hasFailed: hasFailed(refund.status),
    };
  }

  /** Throws when the signature is wrong. */
  readEvent(body: Buffer, signature: string, secret: string): Stripe.Event {
    return this.stripe.webhooks.constructEvent(body, signature, secret);
  }
}

const hasFailed = (refundStatus: string | null) => refundStatus === 'failed' || refundStatus === 'canceled';

const idOf = (value: string | { id: string } | null | undefined) =>
  typeof value === 'string' ? value : (value?.id ?? null);

function toChargeState({ id, status }: Stripe.PaymentIntent): ChargeState {
  if (status === 'succeeded') return { status: 'paid', intentId: id };
  // Needing the person is a refusal too: they are not here, and never get this payment to confirm.
  if (status === 'requires_payment_method' || status === 'requires_action' || status === 'canceled') return { status: 'refused' };
  // Anything else is not known to have failed, so nobody may be asked to pay again.
  return { status: 'processing', intentId: id };
}

function toState(session: Stripe.Checkout.Session): CheckoutState {
  if (session.payment_status === 'paid') {
    const intent = session.payment_intent;
    return {
      status: 'paid',
      intentId: idOf(intent)!,
      customerId: idOf(session.customer),
      cardId: typeof intent === 'object' ? idOf(intent?.payment_method) : null,
    };
  }
  // Complete but not paid cannot happen with cards; treating it as open means looking again later.
  return { status: session.status === 'expired' ? 'expired' : 'open' };
}
