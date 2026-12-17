import {
  clubPaymentSettingsSchema,
  receiptsQuerySchema,
  simulatedPaymentSchema,
  type CheckoutResponse,
  type ClubPaymentsResponse,
  type ReceiptsResponse,
  type SimulatedCheckout,
} from '@bookpadel/shared';
import type { FastifyPluginAsync } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError, notFound } from '../../errors.ts';
import { createLimiter } from '../../lib/rate-limit.ts';
import { currentUser, requireRole } from '../../plugins/session.ts';
import { receiptsCsv } from './receipts.ts';
import type { PaymentService } from './service.ts';
import type { SimulatedProvider } from './simulated.ts';
import type { StripeProvider } from './stripe.ts';

/** How the logged-in owner's club gets paid. */
export const clubPaymentRoutes: FastifyPluginAsyncZod<{ payments: PaymentService }> = async (app, { payments }) => {
  app.addHook('preValidation', requireRole('club'));

  app.get('/', (request): Promise<ClubPaymentsResponse> => payments.forClub(currentUser(request).id));

  app.put('/', { schema: { body: clubPaymentSettingsSchema } }, async (request): Promise<ClubPaymentsResponse> => {
    const { id } = currentUser(request);
    await payments.setPayAtClub(id, request.body.payAtClub);
    return payments.forClub(id);
  });

  app.post(
    '/connect',
    { preHandler: createLimiter(app, 'connect-account', 20, '1 hour', (request) => currentUser(request).id) },
    async (request): Promise<CheckoutResponse> => ({ url: await payments.connect(currentUser(request)) }),
  );

  /** Online payments and refunds by day, for the club's cash register. */
  app.get('/receipts', { schema: { querystring: receiptsQuerySchema } }, (request): Promise<ReceiptsResponse> =>
    payments.receipts(currentUser(request).id, request.query),
  );

  app.get('/receipts.csv', { schema: { querystring: receiptsQuerySchema } }, async (request, reply) => {
    const user = currentUser(request);
    const { from, to } = request.query;
    const receipts = await payments.receipts(user.id, request.query);
    return reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="incasari-${from}-${to}.csv"`)
      .send(receiptsCsv(receipts, user.locale));
  });

  /** After coming back from the provider. */
  app.post('/refresh', async (request): Promise<ClubPaymentsResponse> => {
    const { id } = currentUser(request);
    await payments.refreshClub(id);
    return payments.forClub(id);
  });
};

/** The pretend payment page. Only exists without a Stripe key, and never in production. */
export const simulatedPaymentRoutes: FastifyPluginAsyncZod<{ simulated: SimulatedProvider }> = async (
  app,
  { simulated },
) => {
  const params = z.object({ id: z.string().max(100) });
  app.addHook('preValidation', requireRole('player'));

  app.get('/:id', { schema: { params } }, async (request): Promise<SimulatedCheckout> => {
    const session = await simulated.find(request.params.id);
    if (session?.state.status !== 'open') throw notFound();
    const { state: _state, ...visible } = session;
    return visible;
  });

  app.post('/:id', { schema: { params, body: simulatedPaymentSchema } }, async (request, reply) => {
    if (!(await simulated.pay(request.params.id, request.body.card))) throw new AppError(409, 'payment_failed');
    return reply.code(204).send();
  });
};

/**
 * Stripe tells us about payments here, also when people close the browser before
 * coming back. The message is only a hint where to look: after checking that it
 * really is from Stripe, the payment itself is read from Stripe.
 */
export const stripeWebhookRoutes: FastifyPluginAsync<{
  stripe: StripeProvider;
  payments: PaymentService;
  secret: string;
}> = async (app, { stripe, payments, secret }) => {
  // The signature covers the exact bytes, so the body must not be parsed first.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_request, body, done) => done(null, body));

  app.post('/webhook', { config: { rateLimit: false } }, async (request, reply) => {
    let event;
    try {
      event = stripe.readEvent(request.body as Buffer, String(request.headers['stripe-signature']), secret);
    } catch {
      throw new AppError(400, 'validation_failed');
    }
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.expired':
        await payments.checkSession(event.data.object.id);
        break;
      case 'refund.created':
      case 'refund.failed': {
        // Always there, because refunds are made on the club's account.
        const account = event.account ?? '';
        const refund = await stripe.readRefund(account, event.data.object.id);
        // Ours are recorded before they are sent; a new one here is the club's, from its dashboard.
        if (event.type === 'refund.created') await payments.clubRefunded(account, refund);
        else await payments.providerRefundFailed(account, refund);
        break;
      }
      case 'account.updated':
        await payments.refreshAccount(event.data.object.id);
        break;
    }
    return reply.code(204).send();
  });
};
