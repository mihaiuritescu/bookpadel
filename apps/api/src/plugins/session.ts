import type { UserRole } from '@bookpadel/shared';
import { and, eq, isNotNull, lt, or } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import type { Redis } from 'ioredis';
import type { Config } from '../config.ts';
import type { Db } from '../db/client.ts';
import { users } from '../db/schema.ts';
import { forbidden, unauthenticated } from '../errors.ts';
import { hashToken, randomToken } from '../lib/secrets.ts';
import { ACTIVITY_GRAIN_DAYS, daysBefore } from '../modules/deletion/periods.ts';

const COOKIE = 'bp_session';
const LIFETIME_SECONDS = 30 * 24 * 60 * 60;

export type UserRow = typeof users.$inferSelect;

interface StoredSession {
  userId: string;
  epoch: number;
}

declare module 'fastify' {
  interface FastifyRequest {
    /** The logged-in user, or null. */
    user: UserRow | null;
  }
  interface FastifyInstance {
    sessions: {
      /** For the live connection, which has no Fastify request. */
      userFromCookies(header: string | undefined): Promise<UserRow | null>;
      start(reply: FastifyReply, user: Pick<UserRow, 'id' | 'sessionEpoch'>): Promise<void>;
      /** Pushes the expiry back, so active people stay logged in. */
      extend(request: FastifyRequest, reply: FastifyReply): Promise<void>;
      end(request: FastifyRequest, reply: FastifyReply): Promise<void>;
    };
  }
}

const redisKey = (token: string) => `session:${hashToken(token)}`;

export const sessionPlugin = fp<{ db: Db; redis: Redis; config: Config }>(
  async (app, { db, redis, config }) => {
    const cookieOptions = {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: config.COOKIE_SECURE,
    } as const;

    const setCookie = (reply: FastifyReply, token: string) =>
      reply.setCookie(COOKIE, token, { ...cookieOptions, maxAge: LIFETIME_SECONDS });

    app.decorateRequest('user', null);

    async function findUser(token: string | undefined): Promise<UserRow | null> {
      const raw = token && (await redis.get(redisKey(token)));
      if (!raw) return null;
      const session = JSON.parse(raw) as StoredSession;
      const [user] = await db.select().from(users).where(eq(users.id, session.userId));
      if (!user || user.status !== 'active' || user.sessionEpoch !== session.epoch) return null;
      if (user.lastActiveAt < daysBefore(new Date(), ACTIVITY_GRAIN_DAYS) || user.inactivityWarnedAt) await markActive(user.id);
      return user;
    }

    /** Any visit keeps the account, and cancels the warning that it will be deleted. */
    async function markActive(userId: string) {
      const now = new Date();
      await db
        .update(users)
        .set({ lastActiveAt: now, inactivityWarnedAt: null })
        .where(and(eq(users.id, userId), or(lt(users.lastActiveAt, daysBefore(now, ACTIVITY_GRAIN_DAYS)), isNotNull(users.inactivityWarnedAt))));
    }

    app.addHook('onRequest', async (request) => {
      request.user = await findUser(request.cookies[COOKIE]);
    });

    app.decorate('sessions', {
      userFromCookies: (header: string | undefined) => findUser(app.parseCookie(header ?? '')[COOKIE]),
      async start(reply: FastifyReply, user: Pick<UserRow, 'id' | 'sessionEpoch'>) {
        const token = randomToken();
        await markActive(user.id);
        const session: StoredSession = { userId: user.id, epoch: user.sessionEpoch };
        await redis.set(redisKey(token), JSON.stringify(session), 'EX', LIFETIME_SECONDS);
        setCookie(reply, token);
      },
      async extend(request: FastifyRequest, reply: FastifyReply) {
        const token = request.cookies[COOKIE];
        if (!token) return;
        if (await redis.expire(redisKey(token), LIFETIME_SECONDS)) setCookie(reply, token);
      },
      async end(request: FastifyRequest, reply: FastifyReply) {
        const token = request.cookies[COOKIE];
        if (token) await redis.del(redisKey(token));
        reply.clearCookie(COOKIE, cookieOptions);
      },
    });
  },
  { name: 'session', dependencies: ['@fastify/cookie'] },
);

export function currentUser(request: FastifyRequest): UserRow {
  if (!request.user) throw unauthenticated();
  return request.user;
}

export const requireUser = async (request: FastifyRequest) => {
  currentUser(request);
};

export const requireRole = (...roles: UserRole[]) => async (request: FastifyRequest) => {
  if (!roles.includes(currentUser(request).role)) throw forbidden();
};
