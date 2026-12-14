import {
  billingCompanySchema,
  billingPersonSchema,
  cuiSchema,
  invoiceRequestSchema,
  issueInvoiceSchema,
  type BillingDetails,
  type ClubInvoicesResponse,
  type CompanyInfo,
  type PlayerInvoice,
} from '@bookpadel/shared';
import type { FastifyReply } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { createLimiter } from '../../lib/rate-limit.ts';
import { currentUser, requireRole } from '../../plugins/session.ts';
import type { BillingService } from './billing.ts';
import type { CompanyRegister } from './company-register.ts';
import type { InvoiceRequests } from './requests.ts';

const params = z.object({ id: z.string().max(36) });

/** Always saved, never shown inside our pages, and kept by no cache. */
const sendPdf = (reply: FastifyReply, { name, content }: { name: string; content: Buffer }) =>
  reply
    .header('content-type', 'application/pdf')
    .header('content-disposition', `attachment; filename="${name}"`)
    .header('cache-control', 'private, no-store')
    .send(content);

/** What a player wants on their invoices. */
export const billingRoutes: FastifyPluginAsyncZod<{ billing: BillingService; register: CompanyRegister }> = async (
  app,
  { billing, register },
) => {
  app.addHook('preValidation', requireRole('player'));
  app.get('/', (request): Promise<BillingDetails> => billing.get(currentUser(request).id));
  app.put(
    '/person',
    { schema: { body: billingPersonSchema } },
    (request): Promise<BillingDetails> => billing.save(currentUser(request).id, { person: request.body }),
  );
  app.put(
    '/company',
    { schema: { body: billingCompanySchema } },
    (request): Promise<BillingDetails> => billing.save(currentUser(request).id, { company: request.body }),
  );
  app.delete('/company', (request): Promise<BillingDetails> => billing.save(currentUser(request).id, { company: null }));

  /** Fills in the form from a company number. */
  app.get(
    '/companies/:cui',
    {
      schema: { params: z.object({ cui: cuiSchema }) },
      // The register answers one request a second for all of us.
      preHandler: createLimiter(app, 'company-lookup', 20, '1 hour', (request) => currentUser(request).id),
    },
    (request): Promise<CompanyInfo> => register.find(request.params.cui),
  );
};

/** A player's own payments and their invoices. */
export const invoiceRoutes: FastifyPluginAsyncZod<{ invoices: InvoiceRequests }> = async (app, { invoices }) => {
  app.addHook('preValidation', requireRole('player'));
  app.get(
    '/',
    { schema: { querystring: z.object({ booking: z.string().max(36) }) } },
    async (request): Promise<{ invoices: PlayerInvoice[] }> => ({
      invoices: await invoices.forPlayer(currentUser(request).id, request.query.booking),
    }),
  );
  app.put(
    '/:id',
    { schema: { params, body: invoiceRequestSchema } },
    async (request): Promise<{ invoices: PlayerInvoice[] }> => ({
      invoices: await invoices.ask(currentUser(request), request.params.id, request.body.billTo),
    }),
  );
  app.get('/:id/file', { schema: { params } }, async (request, reply) =>
    sendPdf(reply, await invoices.download(currentUser(request).id, request.params.id)),
  );
};

/** What the logged-in owner's club was asked for. */
export const clubInvoiceRoutes: FastifyPluginAsyncZod<{ invoices: InvoiceRequests }> = async (app, { invoices }) => {
  app.addHook('preValidation', requireRole('club'));
  app.get('/', (request): Promise<ClubInvoicesResponse> => invoices.forClub(currentUser(request).id));
  app.put(
    '/:id',
    { schema: { params, body: issueInvoiceSchema } },
    (request): Promise<ClubInvoicesResponse> => invoices.issue(currentUser(request).id, request.params.id, request.body),
  );
  app.put(
    '/:id/file',
    { schema: { params }, config: { rateLimit: { max: 60, timeWindow: '10 minutes' } } },
    (request): Promise<ClubInvoicesResponse> => invoices.attach(currentUser(request).id, request.params.id, request),
  );
  app.get('/:id/file', { schema: { params } }, async (request, reply) =>
    sendPdf(reply, await invoices.download(currentUser(request).id, request.params.id)),
  );
};
