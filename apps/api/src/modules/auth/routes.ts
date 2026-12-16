import {
  changePasswordSchema,
  completeRegistrationSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  type SessionResponse,
} from '@bookpadel/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Db } from '../../db/client.ts';
import type { BackgroundTasks } from '../../lib/background.ts';
import type { Realtime } from '../../lib/realtime.ts';
import { byIp, createLimiter } from '../../lib/rate-limit.ts';
import { hashToken } from '../../lib/secrets.ts';
import { currentUser, requireUser } from '../../plugins/session.ts';
import { toCurrentUser } from '../me/current-user.ts';
import type { AuthService } from './service.ts';

const byEmail = (request: FastifyRequest) => hashToken((request.body as { email: string }).email);
const byUser = (request: FastifyRequest) => currentUser(request).id;

interface Options {
  db: Db;
  auth: AuthService;
  background: BackgroundTasks;
  realtime: Realtime;
}

export const authRoutes: FastifyPluginAsyncZod<Options> = async (app, { db, auth, background, realtime }) => {
  // Per account and address: stops guessing one password. Per address: stops
  // trying a common password on many accounts.
  const loginLimits = [
    createLimiter(app, 'login-account', 10, '5 minutes', (request) => `${byIp(request)}:${byEmail(request)}`),
    createLimiter(app, 'login-ip', 30, '5 minutes', byIp),
  ];
  // For links from emails. Enough for a club's Wi-Fi, where many people share an address.
  const linkLimit = (name: string) => createLimiter(app, name, 30, '15 minutes', byIp);
  // Shared by every form that sends email, so nobody's inbox can be flooded.
  const emailLimits = [
    createLimiter(app, 'email-ip', 30, '1 hour', byIp),
    createLimiter(app, 'email-address', 3, '15 minutes', byEmail),
  ];

  app.get('/session', async (request, reply): Promise<SessionResponse> => {
    if (!request.user) return { user: null };
    await app.sessions.extend(request, reply);
    return { user: await toCurrentUser(db, request.user) };
  });

  // Registration and password reset answer the same, equally fast, whether or
  // not the address has an account.
  app.post('/register', { schema: { body: registerSchema }, preHandler: emailLimits }, async (request, reply) => {
    background.run('registration', () => auth.requestRegistration(request.body));
    return reply.code(204).send();
  });

  app.post(
    '/forgot-password',
    { schema: { body: forgotPasswordSchema }, preHandler: emailLimits },
    async (request, reply) => {
      background.run('password reset', () => auth.requestPasswordReset(request.body.email));
      return reply.code(204).send();
    },
  );

  app.post(
    '/complete-registration',
    { schema: { body: completeRegistrationSchema }, preHandler: linkLimit('complete-registration-ip') },
    async (request, reply): Promise<SessionResponse> => {
      const user = await auth.completeRegistration(request.body.token, request.body.password);
      await app.sessions.end(request, reply);
      await app.sessions.start(reply, user);
      reply.code(201);
      return { user: await toCurrentUser(db, user) };
    },
  );

  app.post(
    '/reset-password',
    { schema: { body: resetPasswordSchema }, preHandler: linkLimit('reset-password-ip') },
    async (request, reply) => {
      realtime.disconnect(await auth.resetPassword(request.body.token, request.body.password));
      return reply.code(204).send();
    },
  );

  app.post(
    '/login',
    { schema: { body: loginSchema }, preHandler: loginLimits },
    async (request, reply): Promise<SessionResponse> => {
      const user = await auth.login(request.body);
      await app.sessions.start(reply, user);
      return { user: await toCurrentUser(db, user) };
    },
  );

  app.post('/logout', async (request, reply) => {
    await app.sessions.end(request, reply);
    return reply.code(204).send();
  });

  app.post(
    '/change-password',
    {
      schema: { body: changePasswordSchema },
      preValidation: requireUser,
      preHandler: createLimiter(app, 'change-password', 10, '5 minutes', byUser),
    },
    async (request, reply) => {
      const { currentPassword, newPassword } = request.body;
      const user = await auth.changePassword(currentUser(request), currentPassword, newPassword);
      realtime.disconnect(user.id);
      await app.sessions.end(request, reply);
      await app.sessions.start(reply, user);
      return reply.code(204).send();
    },
  );
};
