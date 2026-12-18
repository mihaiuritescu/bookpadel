import {
  rankingSchema,
  resultAnswerSchema,
  resultInputSchema,
  scoreSchema,
  type ClubRanking,
  type PlayerStats,
  type ScoreCheck,
  type Match,
} from '@bookpadel/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { createLimiter } from '../../lib/rate-limit.ts';
import { currentUser, requireRole } from '../../plugins/session.ts';
import type { Db } from '../../db/client.ts';
import type { MatchService } from '../matches/service.ts';
import type { ResultService } from './service.ts';
import { clubRanking, playerStats } from './stats.ts';

const params = z.object({ id: z.string().max(36) });

/** Mounted at `/api`: the paths belong to matches, to the player and to clubs. */
export const resultRoutes: FastifyPluginAsyncZod<{ results: ResultService; matches: MatchService; db: Db }> = async (
  app,
  { results, matches, db },
) => {
  app.addHook('preValidation', requireRole('player'));
  const byUser = (request: Parameters<typeof currentUser>[0]) => currentUser(request).id;
  const checkLimit = createLimiter(app, 'score-check', 300, '1 hour', byUser);
  const enterLimit = createLimiter(app, 'result-enter', 60, '1 hour', byUser);

  /** Says whether a score is possible, and who it makes the winner. The form asks before it sends. */
  app.post(
    '/matches/score/validate',
    { schema: { body: scoreSchema }, preHandler: checkLimit },
    async (request): Promise<ScoreCheck> => results.check(request.body),
  );

  app.post(
    '/matches/:id/result',
    { schema: { params, body: resultInputSchema }, preHandler: enterLimit },
    async (request): Promise<{ booking: Match }> => {
      const user = currentUser(request);
      await results.submit(user, request.params.id, request.body);
      return { booking: await matches.get(user.id, request.params.id) };
    },
  );

  app.post(
    '/matches/:id/result/answer',
    { schema: { params, body: resultAnswerSchema }, preHandler: enterLimit },
    async (request): Promise<{ booking: Match }> => {
      const user = currentUser(request);
      await results.answer(user, request.params.id, request.body.accept);
      return { booking: await matches.get(user.id, request.params.id) };
    },
  );

  /** Corrects a result that counts. It changes nothing until one of the other team agrees. */
  app.post(
    '/matches/:id/result/change',
    { schema: { params, body: resultInputSchema }, preHandler: enterLimit },
    async (request): Promise<{ booking: Match }> => {
      const user = currentUser(request);
      await results.propose(user, request.params.id, request.body);
      return { booking: await matches.get(user.id, request.params.id) };
    },
  );

  app.post(
    '/matches/:id/result/change/answer',
    { schema: { params, body: resultAnswerSchema }, preHandler: enterLimit },
    async (request): Promise<{ booking: Match }> => {
      const user = currentUser(request);
      await results.answerChange(user, request.params.id, request.body.accept);
      return { booking: await matches.get(user.id, request.params.id) };
    },
  );

  app.delete('/matches/:id/result/change', { schema: { params } }, async (request): Promise<{ booking: Match }> => {
    const user = currentUser(request);
    await results.withdrawChange(user, request.params.id);
    return { booking: await matches.get(user.id, request.params.id) };
  });

  app.get('/me/stats', (request): Promise<PlayerStats> => playerStats(db, currentUser(request).id));

  app.get(
    '/clubs/:id/ranking',
    { schema: { params, querystring: rankingSchema } },
    (request): Promise<ClubRanking> => clubRanking(db, currentUser(request).id, request.params.id, request.query.period),
  );
};
