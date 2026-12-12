import { clubSearchSchema, type AvailabilityResponse, type ClubSearchResponse, type PublicClub } from '@bookpadel/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { ClubDirectory } from './directory.ts';

const params = z.object({ id: z.string().max(36) });

/** Open to everyone, also without an account. */
export const publicClubRoutes: FastifyPluginAsyncZod<{ directory: ClubDirectory }> = async (app, { directory }) => {
  app.get(
    '/',
    { schema: { querystring: clubSearchSchema } },
    (request): Promise<ClubSearchResponse> => directory.search(request.query),
  );

  app.get(
    '/:id',
    { schema: { params } },
    async (request): Promise<{ club: PublicClub }> => ({ club: await directory.get(request.params.id) }),
  );

  app.get(
    '/:id/availability',
    { schema: { params, querystring: z.object({ date: z.iso.date() }) } },
    (request): Promise<AvailabilityResponse> => directory.availability(request.params.id, request.query.date),
  );
};
