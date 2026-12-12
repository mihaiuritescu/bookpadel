import { clubSearchSchema, type AvailabilityResponse, type ClubSearchResponse, type PublicClub } from '@bookpadel/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { currentUser, requireRole } from '../../plugins/session.ts';
import type { ClubDirectory } from './directory.ts';

const params = z.object({ id: z.string().max(36) });

/** Only players have favourites; everyone else sees none. */
const playerId = (request: FastifyRequest) => (request.user?.role === 'player' ? request.user.id : null);

/** Open to everyone, also without an account. */
export const publicClubRoutes: FastifyPluginAsyncZod<{ directory: ClubDirectory }> = async (app, { directory }) => {
  app.get(
    '/',
    { schema: { querystring: clubSearchSchema } },
    async (request): Promise<ClubSearchResponse> => {
      if (request.query.favourites) await requireRole('player')(request);
      return directory.search(request.query, playerId(request));
    },
  );

  app.get(
    '/:id',
    { schema: { params } },
    async (request): Promise<{ club: PublicClub }> => ({
      club: await directory.get(request.params.id, playerId(request)),
    }),
  );

  app.get(
    '/:id/availability',
    { schema: { params, querystring: z.object({ date: z.iso.date() }) } },
    (request): Promise<AvailabilityResponse> => directory.availability(request.params.id, request.query.date),
  );

  app.put('/:id/favourite', { schema: { params }, preValidation: requireRole('player') }, async (request, reply) => {
    await directory.setFavourite(currentUser(request), request.params.id, true);
    return reply.code(204).send();
  });

  app.delete('/:id/favourite', { schema: { params }, preValidation: requireRole('player') }, async (request, reply) => {
    await directory.setFavourite(currentUser(request), request.params.id, false);
    return reply.code(204).send();
  });
};
