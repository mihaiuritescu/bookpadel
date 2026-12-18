import type { SimulatedCard, SimulatedCheckout } from '@bookpadel/shared';
import type { Redis } from 'ioredis';
import { randomToken } from '../../lib/secrets.ts';
import type { ChargeLookup, ChargeState, CheckoutInput, CheckoutState, PaymentProvider, SavedCardCharge } from './provider.ts';

interface Session extends SimulatedCheckout {
  state: CheckoutState;
}

const LIFETIME_SECONDS = 24 * 60 * 60;
const key = (sessionId: string) => `simulated-checkout:${sessionId}`;
const chargeKey = (paymentId: string) => `simulated-charge:${paymentId}`;

/** Behaves like Stripe without any money, for development and tests. */
export class SimulatedProvider implements PaymentProvider {
  constructor(
    private readonly redis: Redis,
    private readonly appUrl: string,
  ) {}

  async createAccount(club: { id: string }): Promise<string> {
    return `sim_${club.id}`;
  }

  async onboardingUrl(): Promise<string> {
    return `${this.appUrl}/club/payments?returned=1`;
  }

  async canCharge(): Promise<boolean> {
    return true;
  }

  async createCheckout(input: CheckoutInput): Promise<{ sessionId: string; url: string }> {
    const sessionId = `sim_${randomToken()}`;
    await this.save(sessionId, {
      amount: input.amount,
      description: input.description,
      savesCard: input.saveCard,
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
      state: { status: 'open' },
    });
    return { sessionId, url: `${this.appUrl}/simulated-payment/${sessionId}` };
  }

  async getCheckout(_account: string, sessionId: string): Promise<CheckoutState> {
    return (await this.find(sessionId))?.state ?? { status: 'expired' };
  }

  async closeCheckout(_account: string, sessionId: string): Promise<CheckoutState> {
    const session = await this.find(sessionId);
    if (session?.state.status === 'open') await this.save(sessionId, { ...session, state: { status: 'expired' } });
    return this.getCheckout('', sessionId);
  }

  async chargeSavedCard(charge: SavedCardCharge): Promise<ChargeState> {
    if (charge.cardId === 'sim_fails_later') return { status: 'refused' };
    const intentId = `sim_${charge.paymentId}`;
    await this.redis.set(chargeKey(charge.paymentId), intentId, 'EX', LIFETIME_SECONDS);
    return { status: 'paid', intentId };
  }

  async findCharge({ paymentId }: ChargeLookup): Promise<ChargeState | null> {
    const intentId = await this.redis.get(chargeKey(paymentId));
    return intentId ? { status: 'paid', intentId } : null;
  }

  async forgetCustomer(): Promise<void> {}

  async refund(): Promise<boolean> {
    return true;
  }

  /** For the pretend payment page. */
  async find(sessionId: string): Promise<Session | null> {
    const raw = await this.redis.get(key(sessionId));
    return raw ? (JSON.parse(raw) as Session) : null;
  }

  /** Returns whether the card was accepted. */
  async pay(sessionId: string, card: SimulatedCard): Promise<boolean> {
    const session = await this.find(sessionId);
    if (session?.state.status !== 'open' || card === 'refused') return false;
    const state = { status: 'paid', intentId: sessionId, customerId: 'sim_customer', cardId: `sim_${card}` } as const;
    await this.save(sessionId, { ...session, state });
    return true;
  }

  private async save(sessionId: string, session: Session): Promise<void> {
    await this.redis.set(key(sessionId), JSON.stringify(session), 'EX', LIFETIME_SECONDS);
  }
}
