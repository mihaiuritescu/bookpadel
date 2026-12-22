import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Config } from '../../config.ts';
import { byIp, createLimiter } from '../../lib/rate-limit.ts';
import type { Db } from '../../db/client.ts';
import { GOOGLE_COOKIE, toLocale, type GoogleFailure, type GoogleLogin } from './google.ts';

interface Options {
  db: Db;
  config: Config;
  google: GoogleLogin;
}

const FLOW_SECONDS = 10 * 60;

/**
 * Both ends are plain navigations: the browser leaves for Google and comes back here, and from here goes
 * on to the app. Whatever goes wrong, the person lands on the login page with a reason in the address.
 */
export const googleRoutes: FastifyPluginAsyncZod<Options> = async (app, { config, google }) => {
  const limit = createLimiter(app, 'google-ip', 40, '15 minutes', byIp);
  const cookie = {
    path: '/api/auth/google',
    httpOnly: true,
    sameSite: 'lax',
    secure: config.COOKIE_SECURE,
  } as const;
  const toLogin = (reason: GoogleFailure) => `${config.APP_URL}/login?google=${reason}`;

  app.get(
    '/start',
    {
      schema: { querystring: z.object({ next: z.string().max(500).optional(), locale: z.string().max(5).optional() }) },
      preHandler: limit,
    },
    async (request, reply) => {
      if (!google.isConfigured) return reply.redirect(toLogin('not_configured'));
      try {
        const { state, url } = await google.begin(request.query.next, toLocale(request.query.locale));
        reply.setCookie(GOOGLE_COOKIE, state, { ...cookie, maxAge: FLOW_SECONDS });
        return reply.redirect(url);
      } catch (error) {
        request.log.error({ err: error }, 'Google login could not start');
        return reply.redirect(toLogin('failed'));
      }
    },
  );

  app.get(
    '/callback',
    {
      schema: {
        querystring: z.object({
          code: z.string().max(2000).optional(),
          state: z.string().max(200).optional(),
          error: z.string().max(100).optional(),
        }),
      },
      preHandler: limit,
    },
    async (request, reply) => {
      const { code, state, error } = request.query;
      const fail = (reason: GoogleFailure) => {
        reply.clearCookie(GOOGLE_COOKIE, cookie);
        return reply.redirect(toLogin(reason));
      };
      if (!google.isConfigured) return fail('not_configured');
      // The answer must come back to the browser that asked.
      if (!state || state !== request.cookies[GOOGLE_COOKIE]) return fail('failed');
      const flow = await google.take(state);
      if (!flow) return fail('failed');
      if (error) return fail(error === 'access_denied' ? 'cancelled' : 'failed');
      if (!code) return fail('failed');
      try {
        const profile = await google.exchange(code, flow);
        if (profile === 'unverified') return fail('unverified');
        const result = await google.resolve(profile, flow.locale);
        if (!result.ok) return fail(result.reason);
        await app.sessions.end(request, reply);
        await app.sessions.start(reply, result.user);
        reply.clearCookie(GOOGLE_COOKIE, cookie);
        // A new player starts by saying their level; the others go where they were going.
        return reply.redirect(`${config.APP_URL}${result.created ? '/welcome' : flow.next}`);
      } catch (problem) {
        request.log.error({ err: problem }, 'Google login failed');
        return fail('failed');
      }
    },
  );
};
