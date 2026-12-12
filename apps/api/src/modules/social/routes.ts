import {
  playerSearchSchema,
  reportSchema,
  type FriendsResponse,
  type PlayerCard,
  type PlayerProfile,
} from '@bookpadel/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { createLimiter } from '../../lib/rate-limit.ts';
import { currentUser, requireRole } from '../../plugins/session.ts';
import type { SocialService } from './service.ts';

const params = z.object({ id: z.string().max(36) });

export const socialRoutes: FastifyPluginAsyncZod<{ social: SocialService }> = async (app, { social }) => {
  app.addHook('preValidation', requireRole('player'));
  // Slow enough that nobody can copy the list of players by searching for every syllable.
  const searchLimit = createLimiter(app, 'player-search', 60, '1 minute', (request) => currentUser(request).id);
  const friendLimit = createLimiter(app, 'friend-request', 50, '1 day', (request) => currentUser(request).id);
  const reportLimit = createLimiter(app, 'report', 10, '1 day', (request) => currentUser(request).id);

  app.get(
    '/',
    { schema: { querystring: playerSearchSchema }, preHandler: searchLimit },
    async (request): Promise<{ players: PlayerCard[] }> => ({
      players: await social.search(currentUser(request).id, request.query.q),
    }),
  );

  app.get('/friends', (request): Promise<FriendsResponse> => social.friends(currentUser(request).id));

  app.get(
    '/:id',
    { schema: { params } },
    async (request): Promise<{ player: PlayerProfile }> => ({
      player: await social.profile(currentUser(request).id, request.params.id),
    }),
  );

  app.put('/:id/friend', { schema: { params }, preHandler: friendLimit }, async (request, reply) => {
    await social.addFriend(currentUser(request), request.params.id);
    return reply.code(204).send();
  });

  app.delete('/:id/friend', { schema: { params } }, async (request, reply) => {
    await social.removeFriend(currentUser(request).id, request.params.id);
    return reply.code(204).send();
  });

  app.put('/:id/block', { schema: { params } }, async (request, reply) => {
    await social.block(currentUser(request).id, request.params.id);
    return reply.code(204).send();
  });

  app.delete('/:id/block', { schema: { params } }, async (request, reply) => {
    await social.unblock(currentUser(request).id, request.params.id);
    return reply.code(204).send();
  });

  app.post('/:id/report', { schema: { params, body: reportSchema }, preHandler: reportLimit }, async (request, reply) => {
    await social.report(currentUser(request).id, request.params.id, request.body);
    return reply.code(204).send();
  });
};
