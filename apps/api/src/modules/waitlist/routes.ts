import { joinWaitlistSchema, type WaitlistEntry } from '@bookpadel/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { createLimiter } from '../../lib/rate-limit.ts';
import { currentUser, requireRole } from '../../plugins/session.ts';
import type { WaitlistService } from './service.ts';

/** A player's waiting list entries. */
export const waitlistRoutes: FastifyPluginAsyncZod<{ waitlist: WaitlistService }> = async (app, { waitlist }) => {
  app.addHook('preValidation', requireRole('player'));

  app.get('/', async (request): Promise<{ entries: WaitlistEntry[] }> => ({
    entries: await waitlist.list(currentUser(request).id),
  }));

  app.post(
    '/',
    {
      schema: { body: joinWaitlistSchema },
      preHandler: createLimiter(app, 'join-waitlist', 60, '1 hour', (request) => currentUser(request).id),
    },
    async (request, reply): Promise<{ entry: WaitlistEntry }> => {
      const entry = await waitlist.join(currentUser(request), request.body);
      reply.code(201);
      return { entry };
    },
  );

  app.delete('/:id', { schema: { params: z.object({ id: z.string().max(36) }) } }, async (request, reply) => {
    await waitlist.leave(currentUser(request).id, request.params.id);
    return reply.code(204).send();
  });
};
