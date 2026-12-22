import {
  bookingRulesSchema,
  closureSchema,
  clubLocationSchema,
  clubProfileSchema,
  courtSchema,
  openingHoursSchema,
  pricesSchema,
  type ClubResponse,
} from '@bookpadel/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { ImageStore } from '../../lib/images.ts';
import { currentUser, requireRole } from '../../plugins/session.ts';
import type { ClubService } from './service.ts';

const params = z.object({ id: z.string().max(36) });
const owner = (request: FastifyRequest) => currentUser(request).id;

/** The logged-in owner's own club. Every change answers with the whole updated club. */
export const clubRoutes: FastifyPluginAsyncZod<{ clubs: ClubService; images: ImageStore }> = async (
  app,
  { clubs, images },
) => {
  app.addHook('preValidation', requireRole('club'));

  app.get('/', async (request): Promise<ClubResponse> => ({ club: await clubs.findByOwner(owner(request)) }));

  app.post('/', { schema: { body: clubProfileSchema } }, async (request, reply): Promise<ClubResponse> => {
    const club = await clubs.create(owner(request), request.body);
    reply.code(201);
    return { club };
  });

  app.put(
    '/profile',
    { schema: { body: clubProfileSchema } },
    async (request): Promise<ClubResponse> => ({ club: await clubs.updateProfile(owner(request), request.body) }),
  );

  app.put(
    '/location',
    { schema: { body: clubLocationSchema } },
    async (request): Promise<ClubResponse> => ({ club: await clubs.updateLocation(owner(request), request.body) }),
  );

  app.put(
    '/booking-rules',
    { schema: { body: bookingRulesSchema } },
    async (request): Promise<ClubResponse> => ({ club: await clubs.updateBookingRules(owner(request), request.body) }),
  );

  app.put(
    '/hours',
    { schema: { body: openingHoursSchema } },
    async (request): Promise<ClubResponse> => ({ club: await clubs.replaceHours(owner(request), request.body.hours) }),
  );

  app.put(
    '/prices',
    { schema: { body: pricesSchema } },
    async (request): Promise<ClubResponse> => ({ club: await clubs.replacePrices(owner(request), request.body.rules) }),
  );

  app.post(
    '/courts',
    { schema: { body: courtSchema } },
    async (request): Promise<ClubResponse> => ({ club: await clubs.addCourt(owner(request), request.body) }),
  );

  app.put(
    '/courts/:id',
    { schema: { params, body: courtSchema } },
    async (request): Promise<ClubResponse> => ({
      club: await clubs.updateCourt(owner(request), request.params.id, request.body),
    }),
  );

  app.delete(
    '/courts/:id',
    { schema: { params } },
    async (request): Promise<ClubResponse> => ({ club: await clubs.removeCourt(owner(request), request.params.id) }),
  );

  app.post(
    '/closures',
    { schema: { body: closureSchema } },
    async (request): Promise<ClubResponse> => ({ club: await clubs.addClosure(owner(request), request.body) }),
  );

  app.delete(
    '/closures/:id',
    { schema: { params } },
    async (request): Promise<ClubResponse> => ({ club: await clubs.removeClosure(owner(request), request.params.id) }),
  );

  app.post(
    '/photos',
    { config: { rateLimit: { max: 40, timeWindow: '10 minutes' } } },
    async (request): Promise<ClubResponse> => {
      const file = await images.saveUpload('clubs', request);
      try {
        return { club: await clubs.addPhoto(owner(request), file) };
      } catch (error) {
        await images.remove('clubs', file);
        throw error;
      }
    },
  );

  app.put(
    '/photos/:id/cover',
    { schema: { params } },
    async (request): Promise<ClubResponse> => ({ club: await clubs.makeCover(owner(request), request.params.id) }),
  );

  app.delete('/photos/:id', { schema: { params } }, async (request): Promise<ClubResponse> => {
    const { club, file } = await clubs.removePhoto(owner(request), request.params.id);
    await images.remove('clubs', file);
    return { club };
  });

  app.post('/submit', async (request): Promise<ClubResponse> => ({ club: await clubs.submit(owner(request)) }));
};
