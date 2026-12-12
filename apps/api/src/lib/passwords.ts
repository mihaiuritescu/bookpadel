import { hash, verify } from '@node-rs/argon2';

// argon2id with the parameters recommended by OWASP.
const options = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };

export const hashPassword = (password: string) => hash(password, options);

let decoyHash: Promise<string> | undefined;

/**
 * Pass `undefined` when the account does not exist: a decoy is checked so that
 * the response takes as long as it would for a real account.
 */
export async function verifyPassword(storedHash: string | undefined, password: string): Promise<boolean> {
  decoyHash ??= hashPassword('decoy');
  const matches = await verify(storedHash ?? (await decoyHash), password);
  return storedHash !== undefined && matches;
}
