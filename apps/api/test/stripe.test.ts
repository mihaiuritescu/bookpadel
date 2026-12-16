import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import Stripe from 'stripe';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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

  it('are accepted for payment pages, saved cards and refunds', async () => {
    for (const saveCard of [true, false]) {
      const { sessionId } = await provider.createCheckout({ ...checkout, saveCard });
      expect(sessionId).toEqual(expect.any(String));
      expect(await provider.getCheckout(account, sessionId)).toHaveProperty('status');
      expect(await provider.closeCheckout(account, sessionId)).toHaveProperty('status');
    }
    await provider.chargeSavedCard({ ...checkout, customerId: 'cus_1', cardId: 'pm_1' });
    const lookup = { paymentId: 'payment-1', account, customerId: 'cus_1', since: new Date() };
    expect(await provider.findCharge({ ...lookup, intentId: null })).toBeNull();
    expect(await provider.findCharge({ ...lookup, intentId: 'pi_1' })).toHaveProperty('status');
    expect(await provider.refund({ refundId: 'refund-1', account, intentId: 'pi_1', amount: 6_000 })).toBe(true);
    expect(await provider.readRefund(account, 're_1')).toMatchObject({ id: expect.any(String), ownId: null, hasFailed: false });
  });

  it('would be refused if they were wrong', async () => {
    const stripe = new Stripe('sk_test_mock', { host: new URL(MOCK_URL).hostname, port: 12111, protocol: 'http' });
    await expect(stripe.refunds.create({ amount: 'much' as never })).rejects.toThrow();
  });
});

/**
 * stripe-mock does not know Accounts v2, so a small server writes down what we send.
 * Whether Stripe accepts it can only be seen in a real sandbox.
 */
describe('club accounts', () => {
  interface Sent { method: string; url: URL; key: unknown; body: unknown }
  let sent: Sent[] = [];
  let answers: { status: number; body: object }[] = [];
  let provider: StripeProvider;
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    sent.push({
      method: request.method!,
      url: new URL(request.url!, 'http://stripe'),
      key: request.headers['idempotency-key'],
      body: body ? JSON.parse(body) : null,
    });
    const answer = answers.shift() ?? { status: 404, body: { error: { code: 'not_found', message: 'Unexpected request' } } };
    // Otherwise the library repeats some refusals by itself.
    response.writeHead(answer.status, { 'content-type': 'application/json', 'stripe-should-retry': 'false' });
    response.end(JSON.stringify(answer.body));
  });
  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    provider = new StripeProvider('sk_test_mock', 'http://localhost:5173', `http://127.0.0.1:${port}`);
  });
  afterAll(() => {
    server.close();
    server.closeAllConnections();
  });
  beforeEach(() => {
    sent = [];
    answers = [];
  });

  const club = { id: 'club-1', name: 'Club', email: 'club@example.ro' };
  const ok = (body: object) => ({ status: 200, body });
  const refusal = (status: number, type: string) => ({ status, body: { error: { type, code: type, message: 'No' } } });
  const created = ok({ id: 'acct_1', object: 'v2.core.account' });

  it('are created so that the club sells, pays the fees and has its own dashboard', async () => {
    answers = [created];
    expect(await provider.createAccount(club)).toBe('acct_1');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ method: 'POST', key: 'account-v2-club-1' });
    expect(sent[0]!.url.pathname).toBe('/v2/core/accounts');
    expect(sent[0]!.body).toEqual({
      contact_email: 'club@example.ro',
      display_name: 'Club',
      dashboard: 'full',
      identity: { country: 'ro' },
      configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
      defaults: { responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' } },
      metadata: { clubId: 'club-1' },
    });
  });

  it('are asked for under a new key only when the club changed in between', async () => {
    answers = [refusal(409, 'idempotency_error'), created];
    expect(await provider.createAccount({ ...club, name: 'New name' })).toBe('acct_1');
    expect(sent.map((request) => request.key)).toEqual(['account-v2-club-1', expect.stringMatching(/^account-v2-club-1-\d+$/)]);

    sent = [];
    answers = [refusal(400, 'invalid_request_error'), created];
    await expect(provider.createAccount(club)).rejects.toThrow(Stripe.errors.StripeError);
    expect(sent).toHaveLength(1);
  });

  it('get a page where the club fills in its details', async () => {
    answers = [ok({ object: 'v2.core.account_link', url: 'https://connect.stripe.com/setup/1' })];
    expect(await provider.onboardingUrl('acct_1')).toBe('https://connect.stripe.com/setup/1');
    const page = 'http://localhost:5173/club/payments?returned=1';
    expect(sent).toHaveLength(1);
    expect(sent[0]!.method).toBe('POST');
    expect(sent[0]!.url.pathname).toBe('/v2/core/account_links');
    expect(sent[0]!.body).toEqual({
      account: 'acct_1',
      use_case: { type: 'account_onboarding', account_onboarding: { return_url: page, refresh_url: page } },
    });
  });

  it('take payments only while card payments are active', async () => {
    const withStatus = (status: string) => ({ merchant: { capabilities: { card_payments: { status, status_details: [] } } } });
    const cases: [object | null, boolean][] = [
      [withStatus('active'), true],
      [withStatus('pending'), false],
      [withStatus('restricted'), false],
      [{ merchant: null }, false],
      [null, false],
    ];
    for (const [configuration, expected] of cases) {
      answers = [ok({ id: 'acct_1', object: 'v2.core.account', configuration })];
      expect(await provider.canCharge('acct_1')).toBe(expected);
    }
    expect(sent[0]!.method).toBe('GET');
    expect(sent[0]!.url.pathname).toBe('/v2/core/accounts/acct_1');
    expect([...sent[0]!.url.searchParams.values()]).toEqual(['configuration.merchant']);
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

  it('passes on refunds as Stripe has them, with the account they came from', async () => {
    const refund = { id: 're_1', intentId: 'pi_1', amount: 6_000, ownId: null, hasFailed: false };
    const read = vi.spyOn(StripeProvider.prototype, 'readRefund').mockResolvedValue(refund);
    const created = vi.spyOn(t.app.payments, 'clubRefunded').mockResolvedValue();
    const failed = vi.spyOn(t.app.payments, 'providerRefundFailed').mockResolvedValue();
    for (const type of ['refund.created', 'refund.failed']) {
      const payload = JSON.stringify({ id: 'evt_2', object: 'event', type, account: 'acct_1', data: { object: { id: 're_1' } } });
      expect((await send(Stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET }), payload)).statusCode).toBe(204);
    }
    expect(read).toHaveBeenCalledWith('acct_1', 're_1');
    expect(created).toHaveBeenCalledExactlyOnceWith('acct_1', refund);
    expect(failed).toHaveBeenCalledExactlyOnceWith('acct_1', refund);
    vi.restoreAllMocks();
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
