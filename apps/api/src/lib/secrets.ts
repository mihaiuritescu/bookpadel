import { createHash, randomBytes } from 'node:crypto';

export const randomToken = () => randomBytes(32).toString('base64url');

/** Tokens are high-entropy, so a fast hash is enough to keep stored copies useless if leaked. */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
