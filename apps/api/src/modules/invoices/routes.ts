import {
  billingCompanySchema,
  billingPersonSchema,
  clubInvoicingSchema,
  cuiSchema,
  type BillingDetails,
  type ClubInvoicingResponse,
  type CompanyInfo,
} from '@bookpadel/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { createLimiter } from '../../lib/rate-limit.ts';
import { currentUser, requireRole, requireUser } from '../../plugins/session.ts';
import type { CompanyRegister } from './company-register.ts';
import type { InvoiceDetails } from './details.ts';

/** What a player wants on their invoices. */
export const billingRoutes: FastifyPluginAsyncZod<{ details: InvoiceDetails }> = async (app, { details }) => {
  app.addHook('preValidation', requireRole('player'));
  app.get('/', (request): Promise<BillingDetails> => details.ofPlayer(currentUser(request).id));
  app.put(
    '/person',
    { schema: { body: billingPersonSchema } },
    (request): Promise<BillingDetails> => details.savePlayer(currentUser(request).id, { person: request.body }),
  );
  app.put(
    '/company',
    { schema: { body: billingCompanySchema } },
    (request): Promise<BillingDetails> => details.savePlayer(currentUser(request).id, { company: request.body }),
  );
  app.delete(
    '/company',
    (request): Promise<BillingDetails> => details.savePlayer(currentUser(request).id, { company: null }),
  );
};

/** What the logged-in owner's club has on its invoices. */
export const clubInvoicingRoutes: FastifyPluginAsyncZod<{ details: InvoiceDetails }> = async (app, { details }) => {
  app.addHook('preValidation', requireRole('club'));
  app.get('/', (request): Promise<ClubInvoicingResponse> => details.ofClub(currentUser(request).id));
  app.put(
    '/',
    { schema: { body: clubInvoicingSchema } },
    (request): Promise<ClubInvoicingResponse> => details.saveClub(currentUser(request).id, request.body),
  );
};

/** Fills in a form from a company number. */
export const companyRoutes: FastifyPluginAsyncZod<{ register: CompanyRegister }> = async (app, { register }) => {
  app.addHook('preValidation', requireUser);
  app.get(
    '/:cui',
    {
      schema: { params: z.object({ cui: cuiSchema }) },
      // The register answers one request a second for all of us.
      preHandler: createLimiter(app, 'company-lookup', 20, '1 hour', (request) => currentUser(request).id),
    },
    (request): Promise<CompanyInfo> => register.find(request.params.cui),
  );
};
