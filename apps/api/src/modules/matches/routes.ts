import {
  guestSchema,
  matchInviteSchema,
  matchSettingsSchema,
  openMatchesSchema,
  type InvitePreview,
  type Match,
  type OpenMatchesResponse,
} from '@bookpadel/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { createLimiter } from '../../lib/rate-limit.ts';
import { currentUser, requireRole } from '../../plugins/session.ts';
import type { MatchService } from './service.ts';

const params = z.object({ id: z.string().max(36) });
const entryParams = params.extend({ entryId: z.string().max(36) });
const tokenParams = z.object({ token: z.string().min(20).max(43) });

export const matchRoutes: FastifyPluginAsyncZod<{ matches: MatchService }> = async (app, { matches }) => {
  app.addHook('preValidation', requireRole('player'));
  // Every invitation is an email to someone.
  const inviteLimit = createLimiter(app, 'match-invite', 60, '1 day', (request) => currentUser(request).id);
  const joinLimit = createLimiter(app, 'match-join', 40, '1 hour', (request) => currentUser(request).id);

  app.get(
    '/open',
    { schema: { querystring: openMatchesSchema } },
    (request): Promise<OpenMatchesResponse> => matches.searchOpen(currentUser(request), request.query),
  );

  app.post(
    '/:id/invites',
    { schema: { params, body: matchInviteSchema }, preHandler: inviteLimit },
    async (request): Promise<{ booking: Match }> => ({
      booking: await matches.invite(currentUser(request), request.params.id, request.body.userIds),
    }),
  );

  app.post(
    '/:id/guests',
    { schema: { params, body: guestSchema } },
    async (request): Promise<{ booking: Match }> => ({
      booking: await matches.addGuest(currentUser(request), request.params.id, request.body.name),
    }),
  );

  app.put(
    '/:id/settings',
    { schema: { params, body: matchSettingsSchema } },
    async (request): Promise<{ booking: Match }> => ({
      booking: await matches.updateSettings(currentUser(request), request.params.id, request.body),
    }),
  );

  app.put(
    '/:id/link',
    { schema: { params, body: z.object({ on: z.boolean() }) } },
    async (request): Promise<{ booking: Match }> => ({
      booking: await matches.setInviteLink(currentUser(request), request.params.id, request.body.on),
    }),
  );

  app.post(
    '/:id/respond',
    { schema: { params, body: z.object({ accept: z.boolean() }) } },
    async (request): Promise<{ booking: Match | null }> => ({
      booking: await matches.respond(currentUser(request), request.params.id, request.body.accept),
    }),
  );

  app.post(
    '/:id/join',
    { schema: { params }, preHandler: joinLimit },
    async (request): Promise<{ booking: Match }> => ({
      booking: await matches.joinOpen(currentUser(request), request.params.id),
    }),
  );

  app.post('/:id/leave', { schema: { params } }, async (request, reply) => {
    await matches.leave(currentUser(request), request.params.id);
    return reply.code(204).send();
  });

  app.post(
    '/:id/players/:entryId/accept',
    { schema: { params: entryParams } },
    async (request): Promise<{ booking: Match }> => ({
      booking: await matches.acceptRequest(currentUser(request), request.params.id, request.params.entryId),
    }),
  );

  app.delete(
    '/:id/players/:entryId',
    { schema: { params: entryParams } },
    async (request): Promise<{ booking: Match }> => ({
      booking: await matches.remove(currentUser(request), request.params.id, request.params.entryId),
    }),
  );
};

/** Links shared outside the app. Looking needs no account, joining does. */
export const inviteLinkRoutes: FastifyPluginAsyncZod<{ matches: MatchService }> = async (app, { matches }) => {
  app.get(
    '/:token',
    { schema: { params: tokenParams } },
    async (request, reply): Promise<{ match: InvitePreview }> => {
      // Not the same for everyone, so no cache may hand it to someone else.
      reply.header('cache-control', 'private, no-store');
      return { match: await matches.previewLink(request.params.token, request.user?.id) };
    },
  );

  app.post(
    '/:token/join',
    { schema: { params: tokenParams }, preValidation: requireRole('player') },
    async (request): Promise<{ booking: Match }> => ({
      booking: await matches.joinByLink(currentUser(request), request.params.token),
    }),
  );
};
