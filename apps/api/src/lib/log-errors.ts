import { writeSync } from 'node:fs';
import { DrizzleQueryError } from 'drizzle-orm';

interface LoggedError {
  type: string;
  code?: string | number;
  errno?: number;
  sqlState?: string;
  statusCode?: number;
  status?: string | number;
  responseCode?: number;
  reason?: string;
  declineCode?: string;
  requestId?: string;
  /** Stripe's names of what a restricted key lacks. */
  permissions?: string[];
  command?: string;
  query?: string;
  stack: string;
}

type Fields = Record<string, unknown>;

const NAME = /^[A-Za-z_$][\w$]{0,63}$/;
const CODE = /^[A-Za-z][\w.-]{0,63}$/;
const SQL_STATE = /^[0-9A-Z]{5}$/;
const MAIL_STATUS = /^[245]\.\d{1,3}\.\d{1,3}$/;
const MAIL_COMMAND = /^[A-Z]{3,10}(?: [A-Z]{2,10})?$/;
const STRIPE_REQUEST = /^req_\w{1,64}$/;
const FRAME = /^\s+at (?:[^()]+ \()?(?:file:\/\/|node:|\/)[^()]*:\d+:\d+\)?$/;
const MOST_ERRORS = 10;

/**
 * For every logged error. Messages and fields can quote anything: passwords, addresses, chat,
 * tokens, payments. So nothing is copied unless it is listed here and looks as it should.
 * A new kind of error shows its type, its codes and where it happened.
 */
export function serializeError(error: unknown): LoggedError {
  try {
    if (!(error instanceof Error)) return { type: typeof error, stack: '' };
    const chain = relatedTo(error);
    const failedQuery = chain.find((item) => item instanceof DrizzleQueryError);
    // Only there does the message start with a code.
    const redis = chain.find((item) => item.name === 'ReplyError' && typeof item.command === 'object');
    const first = <T>(read: (item: Error & Fields) => T | undefined) =>
      chain.map(read).find((value) => value !== undefined);

    return {
      type: matching(error.constructor.name, NAME) ?? 'Error',
      code: redis
        ? matching(redis.message.split(' ', 1)[0], CODE)
        : first((item) => matching(item.code, CODE) ?? numeric(item.code)),
      errno: first((item) => numeric(item.errno)),
      sqlState: first((item) => matching(item.sqlState, SQL_STATE)),
      statusCode: first((item) => numeric(item.statusCode)),
      status: first((item) => matching(item.status, MAIL_STATUS) ?? numeric(item.status)),
      responseCode: first((item) => numeric(item.responseCode)),
      reason: first((item) => matching(item.reason, CODE)),
      declineCode: first((item) => matching(item.decline_code, CODE)),
      requestId: first((item) => matching(item.requestId, STRIPE_REQUEST)),
      permissions: first(missingPermissions),
      command: redis
        ? matching((redis.command as Fields).name, NAME)
        : first((item) => matching(item.command, MAIL_COMMAND)),
      // With placeholders where the values were.
      query: failedQuery?.query as string | undefined,
      stack: (failedQuery && framesOf(failedQuery)) || chain.map(framesOf).find(Boolean) || '',
    };
  } catch {
    // Logging must not fail, whatever was thrown.
    return { type: 'Unreadable', stack: '' };
  }
}

/**
 * For what nobody caught: Node would print the error with its message and all its fields.
 * Call it once the settings are checked, because what is wrong with those should be readable.
 */
export function logCrashesSafely(): void {
  process.on('uncaughtException', (error) => {
    const line = { level: 60, time: Date.now(), err: serializeError(error), msg: 'The process crashed' };
    writeSync(process.stderr.fd, `${JSON.stringify(line)}\n`);
    process.exit(1);
  });
}

/** The error with its causes, the errors it groups and, for Stripe, the failed connection behind it. */
function relatedTo(error: Error): (Error & Fields)[] {
  const found = new Set<Error & Fields>();
  const visit = (value: unknown) => {
    if (!(value instanceof Error) || found.size >= MOST_ERRORS) return;
    const item = value as Error & Fields;
    if (found.has(item)) return;
    found.add(item);
    visit(item.cause);
    visit(item.detail);
    if (Array.isArray(item.errors)) item.errors.forEach(visit);
  };
  visit(error);
  return [...found];
}

const matching = (value: unknown, shape: RegExp) =>
  typeof value === 'string' && shape.test(value) ? value : undefined;

const numeric = (value: unknown) => (typeof value === 'number' ? value : undefined);

function missingPermissions(error: Error & Fields): string[] | undefined {
  if (error.type !== 'StripePermissionError') return undefined;
  return error.message.match(/\brak_[a-z_]+\b/g) ?? undefined;
}

/**
 * Only the lines of code. The stack starts with the message as it was when the error was made,
 * which can look like such lines itself: without knowing where it ends, none are kept.
 */
function framesOf({ stack, message }: Error): string {
  if (typeof stack !== 'string') return '';
  let frames = '';
  // The stack can also be from before there was a message.
  const header = stack.split('\n', 1)[0]!;
  if (NAME.test(header)) {
    frames = stack.slice(header.length);
  } else if (message) {
    // After the colon, or a short message is found in the error's name.
    const at = stack.indexOf(`: ${message}`);
    if (at === -1 || stack.slice(0, at).includes('\n')) return '';
    frames = stack.slice(at + 2 + message.length);
    if (!frames.startsWith('\n')) return '';
  }
  return frames
    .split('\n')
    .filter((line) => FRAME.test(line))
    .map((line) => `\n${line}`)
    .join('');
}
