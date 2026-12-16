import { stdSerializers } from 'pino';

type Logged = Error & Record<string, unknown>;
interface LoggedError {
  type: string;
  message: string;
  stack: string;
  [key: string]: unknown;
}

/**
 * For every logged error. Failed queries carry their values, so password hashes, addresses
 * and messages, in the message, the stack and several fields. MySQL's own message can quote
 * them too. Of those errors only the query, the codes and where it happened are kept.
 */
export function serializeError(error: Error): LoggedError {
  const chain = causesOf(error);
  const query = chain.find((item) => typeof item.query === 'string' && 'params' in item);
  const mysql = chain.find((item) => 'sqlMessage' in item || 'sql' in item);
  if (query || mysql) {
    return {
      type: error.constructor.name,
      message: 'A database query failed',
      code: mysql?.code ?? chain.find((item) => item.code)?.code,
      errno: mysql?.errno,
      sqlState: mysql?.sqlState,
      // With placeholders where the values were.
      query: query?.query,
      stack: framesOf((query ?? mysql)!),
    };
  }
  // Redis puts the command's values on the error, for example a session.
  const redis = chain.find((item) => Array.isArray((item.command as { args?: unknown } | undefined)?.args));
  if (redis) {
    const { name } = redis.command as { name: string };
    return { type: error.constructor.name, message: redis.message, command: name, stack: framesOf(redis) };
  }
  return stdSerializers.err(error) as LoggedError;
}

function causesOf(error: unknown): Logged[] {
  const chain: Logged[] = [];
  for (let current = error; current instanceof Error && !chain.includes(current as Logged); current = current.cause) {
    chain.push(current as Logged);
  }
  return chain;
}

/** Only the lines of code: the stack starts with the whole message, which can look like such lines itself. */
function framesOf({ stack, message }: Logged): string {
  const at = stack?.indexOf(message) ?? -1;
  return at === -1 ? '' : stack!.slice(at + message.length);
}
