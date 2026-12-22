import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export const CLIENT_ID = 'test-client.apps.googleusercontent.com';
export const CLIENT_SECRET = 'test-secret';

interface Grant {
  claims: Record<string, unknown>;
  challenge: string;
  signWith: 'good' | 'other';
}

/** Enough of Google's login for the real code to run against: the configuration, the keys and the exchange of a code. */
export async function startFakeGoogle() {
  const keyOf = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
  const good = keyOf();
  const other = keyOf();
  const grants = new Map<string, Grant>();
  let origin = '';

  const sign = (claims: Record<string, unknown>, which: 'good' | 'other') => {
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const input = `${part({ alg: 'RS256', kid: 'k1', typ: 'JWT' })}.${part(claims)}`;
    const signature = createSign('RSA-SHA256').update(input).sign((which === 'good' ? good : other).privateKey).toString('base64url');
    return `${input}.${signature}`;
  };

  const server = createServer((request, response) => {
    const url = new URL(request.url!, origin);
    const json = (body: unknown, status = 200) => {
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    };
    if (url.pathname === '/.well-known/openid-configuration') {
      return json({
        issuer: 'https://accounts.google.com',
        authorization_endpoint: `${origin}/auth`,
        token_endpoint: `${origin}/token`,
        jwks_uri: `${origin}/certs`,
      });
    }
    if (url.pathname === '/certs') {
      return json({ keys: [{ ...good.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] });
    }
    if (url.pathname === '/token' && request.method === 'POST') {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        const form = new URLSearchParams(Buffer.concat(chunks).toString());
        const grant = grants.get(form.get('code') ?? '');
        grants.delete(form.get('code') ?? '');
        const verifier = form.get('code_verifier') ?? '';
        const challenge = createHash('sha256').update(verifier).digest('base64url');
        if (
          !grant ||
          form.get('client_id') !== CLIENT_ID ||
          form.get('client_secret') !== CLIENT_SECRET ||
          form.get('grant_type') !== 'authorization_code' ||
          challenge !== grant.challenge
        ) {
          return json({ error: 'invalid_grant' }, 400);
        }
        return json({ id_token: sign(grant.claims, grant.signWith), access_token: 'unused' });
      });
      return;
    }
    json({ error: 'not_found' }, 404);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    discoveryUrl: `${origin}/.well-known/openid-configuration`,
    origin,
    /**
     * The person agrees at Google: gives the code that Google would send back. `claims` are those of the
     * identity token, over the defaults of a normal one.
     */
    approve(authUrl: string, claims: Record<string, unknown>, signWith: 'good' | 'other' = 'good') {
      const params = new URL(authUrl).searchParams;
      const code = randomBytes(12).toString('hex');
      grants.set(code, {
        challenge: params.get('code_challenge')!,
        signWith,
        claims: {
          iss: 'https://accounts.google.com',
          aud: CLIENT_ID,
          exp: Math.floor(Date.now() / 1000) + 3600,
          nonce: params.get('nonce'),
          email_verified: true,
          ...claims,
        },
      });
      return { code, state: params.get('state')! };
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
