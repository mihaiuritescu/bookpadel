import { deleteAccountSchema, type DeletionPlan } from '@bookpadel/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { createLimiter } from '../../lib/rate-limit.ts';
import { currentUser, requireRole } from '../../plugins/session.ts';
import type { AccountDeletion } from './service.ts';

/** Players delete themselves. Clubs, whose bookings are other people's, and admins ask by email. */
export const deletionRoutes: FastifyPluginAsyncZod<{ deletion: AccountDeletion }> = async (app, { deletion }) => {
  app.addHook('preValidation', requireRole('player'));

  app.get('/', (request): Promise<DeletionPlan> => deletion.plan(currentUser(request).id));

  app.post(
    '/',
    {
      schema: { body: deleteAccountSchema },
      // The same count as changing the password, so this is no second way to guess it.
      preHandler: createLimiter(app, 'change-password', 10, '5 minutes', (request) => currentUser(request).id),
    },
    async (request, reply) => {
      await deletion.delete(currentUser(request), request.body);
      await app.sessions.end(request, reply);
      return reply.code(204).send();
    },
  );
};
