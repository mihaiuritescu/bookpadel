import {
  calendarEntrySchema,
  clubCancelSchema,
  createBookingSchema,
  payBookingSchema,
  type CalendarResponse,
  type CheckoutResponse,
  type Match,
  type PaymentOutcome,
} from '@bookpadel/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { createLimiter } from '../../lib/rate-limit.ts';
import { currentUser, requireRole } from '../../plugins/session.ts';
import type { MatchService } from '../matches/service.ts';
import type { PaymentService } from '../payments/service.ts';
import type { BookingService } from './service.ts';

const params = z.object({ id: z.string().max(36) });

/** A player's bookings: the ones they made and the matches they are in. */
export const bookingRoutes: FastifyPluginAsyncZod<{
  bookings: BookingService;
  matches: MatchService;
  payments: PaymentService;
}> = async (app, { bookings, matches, payments }) => {
  app.addHook('preValidation', requireRole('player'));

  app.get(
    '/',
    { schema: { querystring: z.object({ scope: z.enum(['upcoming', 'pending', 'past']).default('upcoming') }) } },
    async (request): Promise<{ bookings: Match[] }> => ({
      bookings: await matches.list(currentUser(request).id, request.query.scope),
    }),
  );

  app.post(
    '/',
    {
      schema: { body: createBookingSchema },
      // Each booking emails the club, so booking and cancelling in a loop must stop somewhere.
      preHandler: createLimiter(app, 'create-booking', 30, '1 hour', (request) => currentUser(request).id),
    },
    async (request, reply): Promise<{ booking: Match; checkoutUrl: string | null }> => {
      const created = await bookings.create(currentUser(request), request.body);
      reply.code(201);
      return created;
    },
  );

  // Each of these opens a page at the payment provider.
  const payLimit = createLimiter(app, 'open-checkout', 30, '1 hour', (request) => currentUser(request).id);

  app.post(
    '/:id/pay',
    { schema: { params, body: payBookingSchema }, preHandler: payLimit },
    async (request): Promise<CheckoutResponse> => ({
      url: await payments.pay(currentUser(request), request.params.id, request.body.what, request.body.billTo),
    }),
  );

  /** Back to the payment page of a booking that is not paid yet. */
  app.post(
    '/:id/checkout',
    { schema: { params } },
    async (request): Promise<CheckoutResponse> => ({
      url: await payments.continueCheckout(currentUser(request), request.params.id),
    }),
  );

  /** After coming back from paying. */
  app.post(
    '/:id/refresh-payment',
    { schema: { params, querystring: z.object({ payment: z.string().max(36).optional() }) } },
    async (request): Promise<{ booking: Match; payment: PaymentOutcome | null }> => {
      const { id } = currentUser(request);
      const payment = await payments.refresh(id, request.params.id, request.query.payment);
      return { booking: await matches.get(id, request.params.id), payment };
    },
  );

  app.post('/:id/abandon', { schema: { params } }, async (request, reply) => {
    await payments.abandon(currentUser(request).id, request.params.id);
    return reply.code(204).send();
  });

  app.get(
    '/:id',
    { schema: { params } },
    async (request): Promise<{ booking: Match }> => ({
      booking: await matches.get(currentUser(request).id, request.params.id),
    }),
  );

  app.post(
    '/:id/cancel',
    { schema: { params } },
    async (request): Promise<{ booking: Match }> => ({
      booking: await bookings.cancelAsPlayer(currentUser(request), request.params.id),
    }),
  );
};

/** The calendar of the logged-in owner's club. */
export const calendarRoutes: FastifyPluginAsyncZod<{ bookings: BookingService }> = async (app, { bookings }) => {
  app.addHook('preValidation', requireRole('club'));

  app.get(
    '/calendar',
    { schema: { querystring: z.object({ date: z.iso.date() }) } },
    (request): Promise<CalendarResponse> => bookings.calendar(currentUser(request).id, request.query.date),
  );

  app.post('/calendar', { schema: { body: calendarEntrySchema } }, async (request): Promise<CalendarResponse> => {
    const ownerId = currentUser(request).id;
    await bookings.addEntry(ownerId, request.body);
    return bookings.calendar(ownerId, request.body.date);
  });

  app.post(
    '/calendar/:id/cancel',
    { schema: { params, body: clubCancelSchema } },
    async (request, reply) => {
      await bookings.cancelAsClub(currentUser(request).id, request.params.id, request.body.reason);
      return reply.code(204).send();
    },
  );
};
