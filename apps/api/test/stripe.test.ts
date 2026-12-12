import Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { StripeProvider } from '../src/modules/payments/stripe.ts';
import { createTestApp, type TestApp } from './helpers.ts';

const MOCK_URL = process.env.STRIPE_MOCK_URL ?? 'http://stripe-mock:12111';
const SECRET = 'whsec_test_secret';

/**
 * stripe-mock is made by Stripe and refuses requests that do not match their real
 * API. Its answers are fixed examples, so this checks what we send, not what happens.
 */
describe('requests to Stripe', () => {
  const provider = new StripeProvider('sk_test_mock', 'http://localhost:5173', MOCK_URL);
  const account = 'acct_1032D82eZvKYlo2C';
  const checkout = {
    paymentId: 'payment-1', bookingId: 'booking-1', account, amount: 6_000, description: 'Padel, Club, 14.12.2026 18:00',
    email: 'ana@example.ro', locale: 'ro' as const, successUrl: 'http://localhost:5173/ok', cancelUrl: 'http://localhost:5173/no',
  };

  it('are accepted for accounts, payment pages, saved cards and refunds', async () => {
    expect(await provider.createAccount({ id: 'club-1', name: 'Club', email: 'club@example.ro' })).toMatch(/^acct_/);
    expect(await provider.onboardingUrl(account)).toMatch(/^https:/);
    expect(await provider.canCharge(account)).toEqual(expect.any(Boolean));
    for (const saveCard of [true, false]) {
      const { sessionId } = await provider.createCheckout({ ...checkout, saveCard });
      expect(sessionId).toEqual(expect.any(String));
      expect(await provider.getCheckout(account, sessionId)).toHaveProperty('status');
      expect(await provider.closeCheckout(account, sessionId)).toHaveProperty('status');
    }
    await provider.chargeSavedCard({ ...checkout, customerId: 'cus_1', cardId: 'pm_1' });
    await provider.refund({ refundId: 'refund-1', account, intentId: 'pi_1', amount: 6_000 });
  });

  it('would be refused if they were wrong', async () => {
    const stripe = new Stripe('sk_test_mock', { host: new URL(MOCK_URL).hostname, port: 12111, protocol: 'http' });
    await expect(stripe.refunds.create({ amount: 'much' as never })).rejects.toThrow();
  });
});

describe('webhook', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ STRIPE_SECRET_KEY: 'sk_test_mock', STRIPE_WEBHOOK_SECRET: SECRET, STRIPE_API_URL: MOCK_URL });
  });
  afterAll(() => t.close());

  const body = JSON.stringify({ id: 'evt_1', object: 'event', type: 'checkout.session.completed', data: { object: { id: 'cs_unknown' } } });
  const send = (signature: string, payload = body) =>
    t.app.inject({ method: 'POST', url: '/api/stripe/webhook', payload, headers: { 'content-type': 'application/json', 'stripe-signature': signature } });
  const sign = (secret: string) => Stripe.webhooks.generateTestHeaderString({ payload: body, secret });

  it('believes only messages signed by Stripe', async () => {
    expect((await send(sign(SECRET))).statusCode).toBe(204);
    expect((await send(sign('whsec_someone_else'))).statusCode).toBe(400);
    expect((await send('t=1,v1=nonsense')).statusCode).toBe(400);
    expect((await send(sign(SECRET), body.replace('cs_unknown', 'cs_other'))).statusCode).toBe(400);
  });

  it('has no pretend payments next to real ones', async () => {
    expect((await t.app.inject({ method: 'GET', url: '/api/simulated-payments/sim_x' })).statusCode).toBe(404);
  });
});

it('offers no pretend payments in production', async () => {
  const t = await createTestApp({ NODE_ENV: 'production' });
  const owner = await t.register({ accountType: 'club' });
  await owner.send('POST', '/api/club', { name: 'Club', description: '', county: 'B', city: 'București', address: 'Str. 1', phone: '0700 000 000', website: '', amenities: [] });
  expect((await owner.send('GET', '/api/club/payments')).json().provider).toBe('off');
  expect((await owner.send('POST', '/api/club/payments/connect')).json().error.code).toBe('payment_unavailable');
  expect((await t.app.inject({ method: 'GET', url: '/api/simulated-payments/sim_x' })).statusCode).toBe(404);
  await t.close();
});
