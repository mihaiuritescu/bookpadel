import {
  messageSchema,
  type AppNotification,
  type ChatMessage,
  type ContactResponse,
  type Conversation,
  type InboxSummary,
  type MessagesResponse,
} from '@bookpadel/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.ts';
import { createLimiter } from '../../lib/rate-limit.ts';
import { currentUser, requireRole } from '../../plugins/session.ts';
import type { PaymentService } from '../payments/service.ts';
import type { NotificationService } from '../notifications/service.ts';
import type { ChatService } from './service.ts';

const params = z.object({ id: z.string().max(36) });

export const chatRoutes: FastifyPluginAsyncZod<{ chat: ChatService }> = async (app, { chat }) => {
  app.addHook('preValidation', requireRole('player'));
  const sendLimit = createLimiter(app, 'send-message', 60, '1 minute', (request) => currentUser(request).id);
  /** New conversations with strangers. */
  const requestLimit = createLimiter(app, 'message-request', 10, '1 day', (request) => currentUser(request).id);

  app.get('/', async (request): Promise<{ conversations: Conversation[] }> => ({
    conversations: await chat.list(currentUser(request).id),
  }));

  app.get(
    '/:id',
    { schema: { params } },
    async (request): Promise<{ conversation: Conversation }> => ({
      conversation: await chat.get(currentUser(request).id, request.params.id),
    }),
  );

  app.get(
    '/:id/messages',
    { schema: { params, querystring: z.object({ before: z.string().max(36).optional() }) } },
    (request): Promise<MessagesResponse> =>
      chat.history(currentUser(request).id, request.params.id, request.query.before),
  );

  app.post(
    '/:id/messages',
    { schema: { params, body: messageSchema }, preHandler: sendLimit },
    async (request, reply): Promise<{ message: ChatMessage }> => {
      const message = await chat.send(currentUser(request).id, request.params.id, request.body.body);
      reply.code(201);
      return { message };
    },
  );

  app.post(
    '/:id/read',
    { schema: { params, body: z.object({ messageId: z.string().max(36) }) } },
    async (request, reply) => {
      await chat.markRead(currentUser(request).id, request.params.id, request.body.messageId);
      return reply.code(204).send();
    },
  );

  app.post(
    '/:id/request',
    { schema: { params, body: z.object({ accept: z.boolean() }) } },
    async (request, reply) => {
      await chat.answerRequest(currentUser(request).id, request.params.id, request.body.accept);
      return reply.code(204).send();
    },
  );

  app.get(
    '/with/:id',
    { schema: { params } },
    (request): Promise<ContactResponse> => chat.contact(currentUser(request).id, request.params.id),
  );

  app.post(
    '/with/:id',
    { schema: { params, body: messageSchema }, preHandler: sendLimit },
    async (request, reply): Promise<{ message: ChatMessage }> => {
      const message = await chat.startDirect(currentUser(request).id, request.params.id, request.body.body, () =>
        requestLimit(request),
      );
      reply.code(201);
      return { message };
    },
  );
};

/** The numbers on the bell and the messages icon, and what is behind the bell. */
export const inboxRoutes: FastifyPluginAsyncZod<{
  db: Db;
  chat: ChatService;
  notifications: NotificationService;
  payments: PaymentService;
}> = async (app, { db, chat, notifications, payments }) => {
  app.addHook('preValidation', requireRole('player'));

  app.get('/', async (request): Promise<InboxSummary> => {
    const { id } = currentUser(request);
    return {
      notifications: await notifications.countUnread(id),
      messages: await chat.countUnread(id),
      overdueBookingId: await payments.overdueBookingId(db, id),
    };
  });

  app.get('/notifications', async (request): Promise<{ notifications: AppNotification[] }> => ({
    notifications: await notifications.list(currentUser(request).id),
  }));

  app.post(
    '/notifications/read',
    { schema: { body: z.object({ ids: z.array(z.string().max(36)).min(1).max(100) }) } },
    async (request, reply) => {
      await notifications.markRead(currentUser(request).id, request.body.ids);
      return reply.code(204).send();
    },
  );
};
