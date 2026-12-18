import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

interface Intent {
  id: string;
  object: 'payment_intent';
  status: string;
  amount: number;
  created: number;
  account: string;
  customer: string | null;
  payment_method: string;
  metadata: Record<string, string>;
}

/**
 * Enough of Stripe to follow money through the real Stripe library. stripe-mock cannot: it
 * remembers nothing. Like Stripe, it answers a repeated key with its first answer, also when
 * that was a 500, and refuses the key with other content.
 */
export async function startFakeStripe() {
  const behaviour = {
    /**
     * `lost`: the money is taken and the answer is a 500. `down`: nothing happens.
     * `processing`: the answer comes before the end. `declined`: the card is refused.
     */
    charge: 'ok' as 'ok' | 'lost' | 'down' | 'processing' | 'declined',
    /** Deleting customers: `forbidden` is a key without write access to them. */
    customers: 'ok' as 'ok' | 'forbidden' | 'missing',
    /** Reading and listing charges fails. */
    lookupDown: false,
    /** The answer to a charge waits for this. */
    gate: null as Promise<void> | null,
  };
  const sessions = new Map<string, Record<string, unknown> & { status: string; amount: number; account: string }>();
  const intents: Intent[] = [];
  const keys = new Map<string, { body: string; status: number; answer: object }>();
  const charges: { key: string; description: string }[] = [];
  const reads: string[] = [];
  const deletedCustomers: { id: string; account: string }[] = [];
  let last = 0;
  const id = (prefix: string) => `${prefix}_${Date.now().toString(36)}${++last}`;

  function addIntent(values: Omit<Intent, 'id' | 'object' | 'created'> & { created?: number }): Intent {
    const intent = { id: id('pi'), object: 'payment_intent' as const, created: Math.floor(Date.now() / 1000), ...values };
    intents.unshift(intent);
    return intent;
  }

  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    const url = new URL(request.url!, 'http://stripe');
    const [version, kind, first, second] = url.pathname.split('/').filter(Boolean);
    const form = new URLSearchParams(body);
    const account = String(request.headers['stripe-account'] ?? '');
    const key = request.headers['idempotency-key'] as string | undefined;
    const send = (status: number, answer: object) => {
      // Otherwise the library waits and repeats by itself, which only makes tests slow.
      response.writeHead(status, { 'content-type': 'application/json', 'stripe-should-retry': 'false' });
      response.end(JSON.stringify(answer));
    };
    const failure = (type: string, message: string, more: object = {}) => ({ error: { type, message, ...more } });

    if (version === 'v2') {
      if (first === 'account_links') return send(200, { url: JSON.parse(body).use_case.account_onboarding.return_url });
      if (request.method === 'POST') return send(200, { id: id('acct') });
      return send(200, { configuration: { merchant: { capabilities: { card_payments: { status: 'active' } } } } });
    }

    if (kind === 'checkout') {
      // /v1/checkout/sessions[/id[/expire]]
      if (!second) {
        const amount = Number(form.get('line_items[0][price_data][unit_amount]'));
        const session = {
          id: id('cs'), object: 'checkout.session', status: 'open', payment_status: 'unpaid', amount, account,
          paymentId: form.get('metadata[paymentId]'), url: '',
        };
        session.url = `https://checkout.test/${session.id}`;
        sessions.set(session.id, session);
        return send(200, session);
      }
      const session = sessions.get(second)!;
      if (url.pathname.endsWith('/expire')) {
        if (session.status !== 'open') return send(400, failure('invalid_request_error', 'Not open'));
        session.status = 'expired';
      }
      return send(200, session);
    }

    if (kind === 'payment_intents' && request.method === 'GET') {
      reads.push(url.pathname + url.search);
      if (behaviour.lookupDown) return send(503, failure('api_error', 'Down'));
      if (first) {
        const intent = intents.find((item) => item.id === first && item.account === account);
        return intent ? send(200, intent) : send(404, failure('invalid_request_error', 'No such PaymentIntent'));
      }
      const customer = url.searchParams.get('customer');
      const since = Number(url.searchParams.get('created[gte]') ?? 0);
      let found = intents.filter(
        (item) => item.account === account && (!customer || item.customer === customer) && item.created >= since,
      );
      const after = url.searchParams.get('starting_after');
      if (after) found = found.slice(found.findIndex((item) => item.id === after) + 1);
      const limit = Number(url.searchParams.get('limit') ?? 10);
      return send(200, { object: 'list', url: '/v1/payment_intents', has_more: found.length > limit, data: found.slice(0, limit) });
    }

    if (kind === 'payment_intents') {
      charges.push({ key: key!, description: form.get('description')! });
      const known = keys.get(key!);
      if (known) {
        if (known.body !== body) return send(400, failure('idempotency_error', 'Other parameters under the same key'));
        return send(known.status, known.answer);
      }
      const mode = behaviour.charge;
      // Nothing ran, so Stripe keeps nothing under the key.
      if (mode === 'down') return send(503, failure('api_error', 'Down'));
      const intent = addIntent({
        status: mode === 'declined' ? 'requires_payment_method' : mode === 'processing' ? 'processing' : 'succeeded',
        amount: Number(form.get('amount')),
        account,
        customer: form.get('customer'),
        payment_method: form.get('payment_method')!,
        metadata: { paymentId: form.get('metadata[paymentId]')!, bookingId: form.get('metadata[bookingId]')! },
      });
      let status = 200;
      let answer: object = { ...intent };
      if (mode === 'lost') [status, answer] = [500, failure('api_error', 'Something went wrong')];
      if (mode === 'declined') [status, answer] = [402, failure('card_error', 'Declined', { code: 'card_declined', payment_intent: intent })];
      keys.set(key!, { body, status, answer });
      await behaviour.gate;
      return send(status, answer);
    }

    if (kind === 'customers' && request.method === 'DELETE') {
      if (behaviour.customers === 'forbidden') return send(403, failure('invalid_request_error', 'No permission'));
      if (behaviour.customers === 'missing') return send(404, failure('invalid_request_error', 'No such customer', { code: 'resource_missing' }));
      deletedCustomers.push({ id: first!, account });
      return send(200, { id: first, object: 'customer', deleted: true });
    }

    if (kind === 'refunds') {
      return send(200, { id: id('re'), object: 'refund', status: 'succeeded', amount: Number(form.get('amount')) });
    }
    return send(404, failure('invalid_request_error', `Not in the fake: ${url.pathname}`));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    behaviour,
    intents,
    keys,
    charges,
    reads,
    deletedCustomers,
    addIntent,
    /** Someone pays on a checkout page. False when it is closed. */
    payPage(pageUrl: string): boolean {
      const session = sessions.get(pageUrl.split('/').at(-1)!);
      if (session?.status !== 'open') return false;
      const customer = id('cus');
      const intent = addIntent({
        status: 'succeeded', amount: session.amount, account: session.account, customer,
        payment_method: id('pm'), metadata: { paymentId: String(session.paymentId) },
      });
      Object.assign(session, { status: 'complete', payment_status: 'paid', customer, payment_intent: intent });
      return true;
    },
    reset() {
      Object.assign(behaviour, { charge: 'ok', customers: 'ok', lookupDown: false, gate: null });
      charges.length = 0;
      reads.length = 0;
      deletedCustomers.length = 0;
    },
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}
