import { Readable } from 'node:stream';
import { DEFAULT_TIMEZONE, exportDataSchema, todayIn } from '@bookpadel/shared';
import type { FastifyReply } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Redis } from 'ioredis';
import type { Config } from '../../config.ts';
import { AppError, forbidden } from '../../errors.ts';
import { verifyPassword } from '../../lib/passwords.ts';
import { createLimiter } from '../../lib/rate-limit.ts';
import { hashToken, randomToken } from '../../lib/secrets.ts';
import { zip, type ZipEntry } from '../../lib/zip.ts';
import { currentUser, requireUser, type UserRow } from '../../plugins/session.ts';
import type { DataExport } from './service.ts';

const COOKIE = 'bp_export';
const PATH = '/api/me/export';
const VALID_SECONDS = 5 * 60;

const ticketKey = (token: string) => `data-export:${hashToken(token)}`;
/** A changed password ends it, as it ends sessions. */
const ownerOf = (user: UserRow) => `${user.id}:${user.sessionEpoch}`;

/**
 * Two steps, so that the browser downloads by itself instead of holding the whole file in the
 * page: the password gives a short-lived cookie, and a plain link with it gives the file.
 */
export const exportRoutes: FastifyPluginAsyncZod<{ redis: Redis; config: Config; exports: DataExport }> = async (
  app,
  { redis, config, exports },
) => {
  app.addHook('preValidation', requireUser);
  const byUser = (request: Parameters<typeof currentUser>[0]) => currentUser(request).id;

  app.post(
    '/',
    {
      schema: { body: exportDataSchema },
      // The same count as changing the password, so this is no second way to guess it.
      preHandler: createLimiter(app, 'change-password', 10, '5 minutes', byUser),
    },
    async (request, reply) => {
      const user = currentUser(request);
      if (!(await verifyPassword(user.passwordHash ?? undefined, request.body.password))) throw new AppError(400, 'wrong_password');
      const token = randomToken();
      await redis.set(ticketKey(token), ownerOf(user), 'EX', VALID_SECONDS);
      reply.setCookie(COOKIE, token, {
        path: PATH,
        httpOnly: true,
        // Stricter than the session: another website must not start the download.
        sameSite: 'strict',
        secure: config.COOKIE_SECURE,
        maxAge: VALID_SECONDS,
      });
      return reply.code(204).send();
    },
  );

  app.get(
    '/',
    {
      exposeHeadRoute: false,
      // It reads everything about a person. Not once only: some phones ask twice for a download.
      preHandler: createLimiter(app, 'data-export', 10, '1 hour', byUser),
    },
    async (request, reply) => {
      const user = currentUser(request);
      const token = request.cookies[COOKIE];
      if (!token || (await redis.get(ticketKey(token))) !== ownerOf(user)) throw forbidden();
      return sendExport(reply, await exports.entriesFor(user));
    },
  );
};

export const sendExport = (reply: FastifyReply, entries: AsyncIterable<ZipEntry>) =>
  reply
    .type('application/zip')
    .header('content-disposition', `attachment; filename="bookpadel-${todayIn(DEFAULT_TIMEZONE)}.zip"`)
    .header('cache-control', 'private, no-store')
    .send(Readable.from(zip(entries), { objectMode: false }));
