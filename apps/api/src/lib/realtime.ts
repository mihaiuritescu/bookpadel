import type { ServerEvents } from '@bookpadel/shared';
import type { FastifyInstance } from 'fastify';
import { Server } from 'socket.io';

/** How often an open connection must still belong to a valid session. */
const RECHECK_MS = 5 * 60_000;

/**
 * The live connection to browsers. It only delivers: everything people do goes
 * through the normal API. With several API servers it needs the Redis adapter.
 */
export class Realtime {
  private io?: Server<Record<string, never>, ServerEvents, Record<string, never>, { userId: string }>;

  attach(app: FastifyInstance): void {
    const io = new Server<Record<string, never>, ServerEvents, Record<string, never>, { userId: string }>(app.server, {
      path: '/api/live',
      serveClient: false,
      maxHttpBufferSize: 10_000,
      // Other websites must not open a connection with a visitor's cookie.
      allowRequest: (request, done) => {
        const { origin, host } = request.headers;
        const ownHost = request.headers['x-forwarded-host'] ?? host;
        done(null, !origin || (URL.canParse(origin) && new URL(origin).host === ownHost));
      },
    });
    this.io = io;

    io.use(async (socket, next) => {
      const user = await app.sessions.userFromCookies(socket.handshake.headers.cookie).catch(() => null);
      if (!user) return next(new Error('unauthenticated'));
      socket.data.userId = user.id;
      await socket.join(user.id);
      next();
    });
    io.on('connection', (socket) => {
      const timer = setInterval(() => {
        void app.sessions
          .userFromCookies(socket.handshake.headers.cookie)
          .then((user) => user ?? socket.disconnect(true))
          .catch(() => {});
      }, RECHECK_MS);
      socket.on('disconnect', () => clearInterval(timer));
    });

    // Open connections would keep the server from closing.
    app.addHook('preClose', async () => {
      io.disconnectSockets(true);
      io.engine.close();
    });
  }

  send<E extends keyof ServerEvents>(userIds: readonly string[], event: E, ...args: Parameters<ServerEvents[E]>): void {
    if (userIds.length > 0) this.io?.to([...userIds]).emit(event, ...args);
  }

  /** After a password change or suspension. */
  disconnect(userId: string): void {
    this.io?.in(userId).disconnectSockets(true);
  }
}
