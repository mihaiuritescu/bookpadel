import Stripe from 'stripe';
import type { CheckoutInput, CheckoutState, PaymentProvider, SavedCardCharge } from './provider.ts';

function isReplayedRefusal(error: unknown): boolean {
  if (!(error instanceof Stripe.errors.StripeError)) return false;
  const status = error.statusCode ?? 0;
  return status >= 400 && status < 500 && error.headers?.['idempotent-replayed'] === 'true';
}

/** Stripe does not allow less. Holds that end sooner close the page themselves. */
const SESSION_MINUTES = 31;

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
    const key = `account-${club.id}`;
    try {
      return await this.createAccountOnce(club, key);
    } catch (error) {
      // Stripe keeps the answer to a key for a day and replays it. A replayed refusal means
      // nothing was created, but the cause may be fixed by now, so ask again under a new key.
      // A replayed success is still returned as before, so a club never gets two accounts.
      if (!isReplayedRefusal(error)) throw error;
      return this.createAccountOnce(club, `${key}-${Date.now()}`);
    }
  }

  private async createAccountOnce(club: { id: string; name: string; email: string }, idempotencyKey: string): Promise<string> {
    const account = await this.stripe.accounts.create(
      {
        country: 'RO',
        email: club.email,
        business_profile: { name: club.name },
        controller: {
          fees: { payer: 'account' },
          losses: { payments: 'stripe' },
          requirement_collection: 'stripe',
          stripe_dashboard: { type: 'full' },
        },
        metadata: { clubId: club.id },
      },
      { idempotencyKey },
    );
    return account.id;
  }

  async onboardingUrl(account: string): Promise<string> {
    const link = await this.stripe.accountLinks.create({
      account,
      type: 'account_onboarding',
      return_url: `${this.appUrl}/club/payments?returned=1`,
      refresh_url: `${this.appUrl}/club/payments?returned=1`,
    });
    return link.url;
  }

  async canCharge(account: string): Promise<boolean> {
    return (await this.stripe.accounts.retrieve(account)).charges_enabled;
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

  async chargeSavedCard(charge: SavedCardCharge): Promise<{ intentId: string } | null> {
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
      return intent.status === 'succeeded' ? { intentId: intent.id } : null;
    } catch (error) {
      // Refused, or the bank wants the person to confirm, who is not here.
      if (error instanceof Stripe.errors.StripeCardError) return null;
      throw error;
    }
  }

  async refund(refund: { refundId: string; account: string; intentId: string; amount: number }): Promise<void> {
    try {
      await this.stripe.refunds.create(
        { payment_intent: refund.intentId, amount: refund.amount, metadata: { refundId: refund.refundId } },
        { stripeAccount: refund.account, idempotencyKey: `refund-${refund.refundId}` },
      );
    } catch (error) {
      // The club was faster, in its own Stripe dashboard.
      if (error instanceof Stripe.errors.StripeError && error.code === 'charge_already_refunded') return;
      throw error;
    }
  }

  /** Throws when the signature is wrong. */
  readEvent(body: Buffer, signature: string, secret: string): Stripe.Event {
    return this.stripe.webhooks.constructEvent(body, signature, secret);
  }
}

const idOf = (value: string | { id: string } | null | undefined) =>
  typeof value === 'string' ? value : (value?.id ?? null);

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
