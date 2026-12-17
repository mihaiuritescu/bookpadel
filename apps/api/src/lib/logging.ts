import { LogController, type FastifyReply, type FastifyRequest, type FastifyServerOptions } from 'fastify';
import { serializeError } from './log-errors.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Every log goes through it: requests, background work and Fastify's own. */
export function withSafeLogging(logger: FastifyServerOptions['logger']): FastifyServerOptions['logger'] {
  if (!logger) return false;
  const options = logger === true ? {} : logger;
  return {
    ...options,
    serializers: {
      ...options.serializers,
      // Fastify's type wants the message, which is what must not be logged.
      err: serializeError as never,
      req: serializeRequest,
    },
    hooks: {
      ...options.hooks,
      logMethod(args, method) {
        method.apply(this, withoutErrorTexts(args) as typeof args);
      },
    },
  };
}

/** Fastify puts the whole address into the text of these two. */
export class SafeLogController extends LogController {
  override routeNotFound(request: FastifyRequest) {
    request.log.info('Route not found');
  }

  override headersAlreadySent(_error: unknown, _request: FastifyRequest, reply: FastifyReply) {
    reply.log.warn('Reply was already sent');
  }
}

function serializeRequest(request: FastifyRequest) {
  return {
    method: request.method,
    url: safePath(request),
    host: request.host,
    remoteAddress: request.ip,
    remotePort: request.socket?.remotePort,
  };
}

/**
 * The route, with only our ids filled in. Addresses also hold invite tokens, searched names,
 * company numbers and payment ids, and an address without a route can hold anything.
 */
function safePath(request: FastifyRequest): string {
  const route = request.routeOptions?.url;
  if (!route) return '(no route)';
  const params = (request.params ?? {}) as Record<string, unknown>;
  return route.replace(/:(\w+)/g, (placeholder, name: string) => {
    const value = params[name];
    return typeof value === 'string' && UUID.test(value) ? value : placeholder;
  });
}

/**
 * The serializer only sees `err`. An error's message also becomes the line's own text when no
 * other is given, and Fastify passes it as that text itself.
 */
function withoutErrorTexts(args: readonly unknown[]): unknown[] {
  const [first, ...rest] = args;
  const texts = rest.map((value) => (value instanceof Error ? serializeError(value).type : value));
  if (typeof first !== 'object' || first === null) return [first, ...texts];

  const details: Record<string, unknown> = first instanceof Error ? { err: first } : { ...first };
  for (const [key, value] of Object.entries(details)) {
    if (key !== 'err' && value instanceof Error) details[key] = serializeError(value);
  }
  if ('err' in details) {
    const message = (details.err as { message?: unknown } | null | undefined)?.message;
    if (texts[0] === undefined || texts[0] === message) texts[0] = 'An error was logged';
  }
  return [details, ...texts];
}
