import { hash, verify } from '@node-rs/argon2';
import { createQueue } from './queue.ts';

// argon2id with the parameters recommended by OWASP.
const options = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };
/**
 * Argon2 runs on Node's four threads, which files and DNS, and so calls to Stripe, need as well.
 * Two at once always leave room for those, however many requests come in.
 */
const inTurn = createQueue(2);

export const hashPassword = (password: string) => inTurn(() => hash(password, options));

let decoyHash: Promise<string> | undefined;

/**
 * Pass `undefined` when the account does not exist: a decoy is checked so that
 * the response takes as long as it would for a real account, waiting included.
 */
export async function verifyPassword(storedHash: string | undefined, password: string): Promise<boolean> {
  decoyHash ??= hashPassword('decoy');
  const against = storedHash ?? (await decoyHash);
  const matches = await inTurn(() => verify(against, password));
  return storedHash !== undefined && matches;
}
