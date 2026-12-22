import { createHash, createPublicKey, randomBytes, verify as verifySignature, type JsonWebKey } from 'node:crypto';
import { DEFAULT_LOCALE, LOCALES, type Locale } from '@bookpadel/shared';
import { and, eq, ne } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import type { Config } from '../../config.ts';
import { isDuplicateKeyError, type Db } from '../../db/client.ts';
import { oauthIdentities, playerProfiles, users } from '../../db/schema.ts';
import type { UserRow } from '../../plugins/session.ts';
import type { BarredAddresses } from '../deletion/barred.ts';

/*
 * Logging in with Google by the authorization code flow, done by the server: the browser is sent to
 * Google and comes back to /api/auth/google/callback with a code that only this server, with its
 * secret, can turn into the person's identity. Nothing of Google's runs in the page, so the content
 * security policy stays as strict as it is.
 *
 *  - `state` ties the answer to the browser that asked (also kept in a cookie): without it someone
 *    could log a victim in to the attacker's account.
 *  - `nonce` ties the identity token to this request, `code_verifier` (PKCE) the code to this browser.
 *  - The identity token's signature, issuer, audience, expiry and nonce are all checked.
 *  - Only an address Google says it has verified is accepted.
 */

const FLOW_SECONDS = 10 * 60;
const TIMEOUT_MS = 8000;
const CLOCK_SKEW_SECONDS = 60;

export const GOOGLE_COOKIE = 'bp_google';

export type GoogleFailure = 'not_configured' | 'cancelled' | 'failed' | 'suspended' | 'barred' | 'unverified';

export interface GoogleProfile {
  subject: string;
  email: string;
  firstName: string;
  lastName: string;
}

interface Flow {
  nonce: string;
  verifier: string;
  next: string;
  locale: Locale;
}

interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
}

type Resolved = { ok: true; user: UserRow; created: boolean } | { ok: false; reason: GoogleFailure };

const base64url = (bytes: Buffer) => bytes.toString('base64url');
const flowKey = (state: string) => `oauth:google:${createHash('sha256').update(state).digest('hex')}`;

/** Only paths of this site: anything else would make the login an open redirect. */
export function safeNext(next: string | undefined): string {
  return next && /^\/(?![/\\])[^\s]*$/.test(next) && !next.startsWith('/api/') ? next : '/home';
}

export class GoogleLogin {
  private discovery: { value: Discovery; at: number } | undefined;
  private keys: { value: Map<string, JsonWebKey>; at: number } | undefined;

  constructor(
    private readonly db: Db,
    private readonly redis: Redis,
    private readonly config: Config,
    private readonly barred: BarredAddresses,
  ) {}

  get isConfigured(): boolean {
    return Boolean(this.config.GOOGLE_CLIENT_ID && this.config.GOOGLE_CLIENT_SECRET);
  }

  private get redirectUri(): string {
    return `${this.config.APP_URL}/api/auth/google/callback`;
  }

  /** Remembers what the answer must match, and returns the address at Google to send the browser to. */
  async begin(next: string | undefined, locale: Locale): Promise<{ state: string; url: string }> {
    const discovery = await this.discover();
    const state = base64url(randomBytes(32));
    const flow: Flow = {
      nonce: base64url(randomBytes(32)),
      verifier: base64url(randomBytes(48)),
      next: safeNext(next),
      locale,
    };
    await this.redis.set(flowKey(state), JSON.stringify(flow), 'EX', FLOW_SECONDS);
    const url = new URL(discovery.authorization_endpoint);
    url.search = new URLSearchParams({
      client_id: this.config.GOOGLE_CLIENT_ID!,
      redirect_uri: this.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      nonce: flow.nonce,
      code_challenge: base64url(createHash('sha256').update(flow.verifier).digest()),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    }).toString();
    return { state, url: url.toString() };
  }

  /** Works once: a second answer with the same state finds nothing. */
  async take(state: string): Promise<Flow | null> {
    const raw = await this.redis.getdel(flowKey(state));
    return raw ? (JSON.parse(raw) as Flow) : null;
  }

  async exchange(code: string, flow: Flow): Promise<GoogleProfile | 'unverified'> {
    const discovery = await this.discover();
    const response = await fetch(discovery.token_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: this.config.GOOGLE_CLIENT_ID!,
        client_secret: this.config.GOOGLE_CLIENT_SECRET!,
        redirect_uri: this.redirectUri,
        grant_type: 'authorization_code',
        code_verifier: flow.verifier,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Google refused the code (${response.status})`);
    const { id_token: idToken } = (await response.json()) as { id_token?: string };
    if (!idToken) throw new Error('Google sent no identity token');
    return this.readIdentity(idToken, discovery, flow.nonce);
  }

  private async readIdentity(token: string, discovery: Discovery, nonce: string): Promise<GoogleProfile | 'unverified'> {
    const [rawHeader, rawClaims, rawSignature] = token.split('.');
    if (!rawHeader || !rawClaims || !rawSignature) throw new Error('Not a token');
    const header = JSON.parse(Buffer.from(rawHeader, 'base64url').toString()) as { alg?: string; kid?: string };
    if (header.alg !== 'RS256' || !header.kid) throw new Error('Unexpected token algorithm');
    const jwk = await this.key(discovery.jwks_uri, header.kid);
    const valid = verifySignature(
      'RSA-SHA256',
      Buffer.from(`${rawHeader}.${rawClaims}`),
      createPublicKey({ key: jwk, format: 'jwk' }),
      Buffer.from(rawSignature, 'base64url'),
    );
    if (!valid) throw new Error('Bad token signature');
    const claims = JSON.parse(Buffer.from(rawClaims, 'base64url').toString()) as Record<string, unknown>;
    const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    const issuers = new Set([discovery.issuer, 'accounts.google.com', 'https://accounts.google.com']);
    if (!issuers.has(String(claims.iss))) throw new Error('Wrong token issuer');
    if (!audience.includes(this.config.GOOGLE_CLIENT_ID)) throw new Error('Token is for another client');
    if (typeof claims.exp !== 'number' || claims.exp < Date.now() / 1000 - CLOCK_SKEW_SECONDS) throw new Error('Token expired');
    if (claims.nonce !== nonce) throw new Error('Wrong nonce');
    if (typeof claims.sub !== 'string' || !claims.sub || typeof claims.email !== 'string' || !claims.email) {
      throw new Error('Token without identity');
    }
    // Google sends a boolean, and in some old tokens the text "true".
    if (claims.email_verified !== true && claims.email_verified !== 'true') return 'unverified';
    const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
    const full = text(claims.name);
    const firstName = text(claims.given_name) || full.split(/\s+/)[0] || claims.email.split('@')[0]!;
    const lastName = text(claims.family_name) || (text(claims.given_name) ? '' : full.split(/\s+/).slice(1).join(' '));
    return {
      subject: claims.sub,
      email: claims.email.toLowerCase(),
      firstName: firstName.slice(0, 60),
      lastName: lastName.slice(0, 60),
    };
  }

  /**
   * Whose account this is. Someone who logged in with Google before is found by Google's id; otherwise an
   * account with the same, verified address is linked to it, whatever its role; otherwise a player is created.
   * Clubs are never created here: they register by email.
   */
  async resolve(profile: GoogleProfile, locale: Locale): Promise<Resolved> {
    try {
      return await this.resolveOnce(profile, locale);
    } catch (error) {
      // Two answers at once for the same person: the second finds the account the first made.
      if (isDuplicateKeyError(error)) return this.resolveOnce(profile, locale);
      throw error;
    }
  }

  private async resolveOnce(profile: GoogleProfile, locale: Locale): Promise<Resolved> {
    const { subject, email } = profile;
    const [linked] = await this.db
      .select({ user: users })
      .from(oauthIdentities)
      .innerJoin(users, eq(users.id, oauthIdentities.userId))
      .where(and(eq(oauthIdentities.provider, 'google'), eq(oauthIdentities.subject, subject)));
    if (linked) return linked.user.status === 'active' ? { ok: true, user: linked.user, created: false } : { ok: false, reason: 'suspended' };

    const [existing] = await this.db.select().from(users).where(and(eq(users.email, email), ne(users.status, 'deleted')));
    if (existing) {
      if (existing.status !== 'active') return { ok: false, reason: 'suspended' };
      const [other] = await this.db
        .select({ id: oauthIdentities.id })
        .from(oauthIdentities)
        .where(and(eq(oauthIdentities.provider, 'google'), eq(oauthIdentities.userId, existing.id)));
      // A different Google account for an address that already has one: not for us to decide.
      if (other) return { ok: false, reason: 'failed' };
      await this.db.insert(oauthIdentities).values({ userId: existing.id, provider: 'google', subject, email });
      return { ok: true, user: existing, created: false };
    }

    if (await this.barred.find(email)) return { ok: false, reason: 'barred' };
    return this.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(users)
        .values({ email, role: 'player', firstName: profile.firstName, lastName: profile.lastName, locale, passwordHash: null })
        .$returningId();
      await tx.insert(playerProfiles).values({ userId: created!.id });
      await tx.insert(oauthIdentities).values({ userId: created!.id, provider: 'google', subject, email });
      const [user] = await tx.select().from(users).where(eq(users.id, created!.id));
      return { ok: true as const, user: user!, created: true };
    });
  }

  private async discover(): Promise<Discovery> {
    if (this.discovery && Date.now() - this.discovery.at < 60 * 60 * 1000) return this.discovery.value;
    const response = await fetch(this.config.GOOGLE_DISCOVERY_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`Google's configuration is not available (${response.status})`);
    const value = (await response.json()) as Discovery;
    this.discovery = { value, at: Date.now() };
    return value;
  }

  private async key(jwksUri: string, kid: string): Promise<JsonWebKey> {
    // Google rotates its keys: an unknown one is looked up again, but not more than once a minute.
    const fresh = this.keys && Date.now() - this.keys.at < 60 * 1000;
    const known = this.keys?.value.get(kid);
    if (known) return known;
    if (fresh) throw new Error('Unknown signing key');
    const response = await fetch(jwksUri, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`Google's keys are not available (${response.status})`);
    const { keys } = (await response.json()) as { keys: (JsonWebKey & { kid?: string })[] };
    this.keys = { value: new Map(keys.flatMap((key) => (key.kid ? [[key.kid, key] as const] : []))), at: Date.now() };
    const found = this.keys.value.get(kid);
    if (!found) throw new Error('Unknown signing key');
    return found;
  }
}

export const toLocale = (value: string | undefined): Locale => (LOCALES as readonly string[]).includes(value ?? '') ? (value as Locale) : DEFAULT_LOCALE;
