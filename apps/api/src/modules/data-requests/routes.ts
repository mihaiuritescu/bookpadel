import {
  dataLookupSchema,
  dataRequestDeleteSchema,
  dataRequestSchema,
  type AdminDataAccount,
  type DeletionPlan,
} from '@bookpadel/shared';
import { eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Redis } from 'ioredis';
import type { Config } from '../../config.ts';
import type { Db } from '../../db/client.ts';
import { users } from '../../db/schema.ts';
import { forbidden } from '../../errors.ts';
import { byIp, createLimiter } from '../../lib/rate-limit.ts';
import { hashToken, randomToken } from '../../lib/secrets.ts';
import { currentUser, requireRole } from '../../plugins/session.ts';
import { sendExport } from '../export/routes.ts';
import type { DataExport } from '../export/service.ts';
import type { DataRequests } from './service.ts';

const COOKIE = 'bp_data_request';
const DOWNLOAD_PATH = '/api/data-request/export';
const VALID_SECONDS = 5 * 60;
const ticketKey = (token: string) => `data-request-export:${hashToken(token)}`;

export const adminDataRequestRoutes: FastifyPluginAsyncZod<{ requests: DataRequests }> = async (app, { requests }) => {
  app.addHook('preValidation', requireRole('admin'));
  const schema = { body: dataLookupSchema };

  app.post('/lookup', { schema }, (request): Promise<AdminDataAccount> => requests.lookUp(request.body.email));

  app.post(
    '/link',
    { schema, preHandler: createLimiter(app, 'data-request-link', 30, '1 hour', (request) => currentUser(request).id) },
    async (request, reply) => {
      await requests.sendLink(request.body.email);
      return reply.code(204).send();
    },
  );

  app.post('/allow', { schema }, async (request, reply) => {
    await requests.allow(request.body.email);
    return reply.code(204).send();
  });
};

/** Behind the emailed link, without a session. */
export const dataRequestRoutes: FastifyPluginAsyncZod<{
  db: Db;
  redis: Redis;
  config: Config;
  requests: DataRequests;
  exports: DataExport;
}> = async (app, { db, redis, config, requests, exports }) => {
  const limit = createLimiter(app, 'data-request-ip', 60, '15 minutes', byIp);

  app.post(
    '/',
    { schema: { body: dataRequestSchema }, preHandler: limit },
    (request): Promise<DeletionPlan> => requests.plan(request.body.token),
  );

  app.post('/delete', { schema: { body: dataRequestDeleteSchema }, preHandler: limit }, async (request, reply) => {
    await requests.delete(request.body);
    return reply.code(204).send();
  });

  // Two steps, as for who is logged in: the browser downloads a plain link by itself.
  app.post('/export', { schema: { body: dataRequestSchema }, preHandler: limit }, async (request, reply) => {
    const user = await requests.userOf(request.body.token);
    const ticket = randomToken();
    await redis.set(ticketKey(ticket), user.id, 'EX', VALID_SECONDS);
    reply.setCookie(COOKIE, ticket, {
      path: DOWNLOAD_PATH,
      httpOnly: true,
      sameSite: 'strict',
      secure: config.COOKIE_SECURE,
      maxAge: VALID_SECONDS,
    });
    return reply.code(204).send();
  });

  app.get(
    '/export',
    { exposeHeadRoute: false, preHandler: createLimiter(app, 'data-request-export', 20, '1 hour', byIp) },
    async (request, reply) => {
      const ticket = request.cookies[COOKIE];
      const userId = ticket && (await redis.get(ticketKey(ticket)));
      if (!userId) throw forbidden();
      const [user] = await db.select().from(users).where(eq(users.id, userId));
      if (user?.status !== 'suspended') throw forbidden();
      return sendExport(reply, await exports.entriesFor(user));
    },
  );
};
