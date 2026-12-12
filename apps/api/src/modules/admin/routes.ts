import {
  CLUB_STATUSES,
  clubDecisionSchema,
  type AdminClubResponse,
  type AdminClubSummary,
  type AdminReport,
} from '@bookpadel/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireRole } from '../../plugins/session.ts';
import type { SocialService } from '../social/service.ts';
import type { ClubService } from '../clubs/service.ts';

const params = z.object({ id: z.string().max(36) });

export const adminRoutes: FastifyPluginAsyncZod<{ clubs: ClubService; social: SocialService }> = async (app, { clubs, social }) => {
  app.addHook('preValidation', requireRole('admin'));

  app.get(
    '/clubs',
    { schema: { querystring: z.object({ status: z.enum(CLUB_STATUSES).optional() }) } },
    async (request): Promise<{ clubs: AdminClubSummary[] }> => ({
      clubs: await clubs.listForAdmin(request.query.status),
    }),
  );

  app.get(
    '/clubs/:id',
    { schema: { params } },
    (request): Promise<AdminClubResponse> => clubs.getForAdmin(request.params.id),
  );

  app.post(
    '/clubs/:id/decision',
    { schema: { params, body: clubDecisionSchema } },
    (request): Promise<AdminClubResponse> => clubs.decide(request.params.id, request.body),
  );

  app.get(
    '/reports',
    { schema: { querystring: z.object({ closed: z.enum(['true', 'false']).default('false') }) } },
    async (request): Promise<{ reports: AdminReport[] }> => ({
      reports: await social.listReports(request.query.closed === 'true'),
    }),
  );

  app.post('/reports/:id/close', { schema: { params } }, async (request, reply) => {
    await social.closeReport(request.params.id);
    return reply.code(204).send();
  });

  app.put(
    '/players/:id/suspended',
    { schema: { params, body: z.object({ suspended: z.boolean() }) } },
    async (request, reply) => {
      await social.setSuspended(request.params.id, request.body.suspended);
      return reply.code(204).send();
    },
  );
};
