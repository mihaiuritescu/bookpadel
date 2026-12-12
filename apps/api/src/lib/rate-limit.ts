import { normalizeIP } from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AppError } from '../errors.ts';

export const byIp = (request: FastifyRequest) => normalizeIP(request.ip);

/** A `preHandler` that counts requests under its own name, so one route can have several limits. */
export function createLimiter(
  app: FastifyInstance,
  name: string,
  max: number,
  timeWindow: string,
  keyOf: (request: FastifyRequest) => string,
) {
  const check = app.createRateLimit({ max, timeWindow, keyGenerator: (request) => `${name}:${keyOf(request)}` });
  return async (request: FastifyRequest) => {
    const result = await check(request);
    if (!result.isAllowed && result.isExceeded) throw new AppError(429, 'rate_limited');
  };
}
