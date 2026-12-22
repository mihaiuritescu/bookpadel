import { z } from 'zod';
import { DEVELOPMENT_KEY } from './modules/deletion/barred.ts';

const flag = z.enum(['true', 'false']).transform((value) => value === 'true');

const optional = z
  .string()
  .optional()
  .transform((value) => value || undefined);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().default(3000),
  /** Public address of the web app, used for links in emails. */
  APP_URL: z.url().transform((url) => url.replace(/\/$/, '')),
  /**
   * Addresses of the proxies in front of the API, comma-separated IPs or CIDRs.
   * Only they may say who the client is. Left empty behind a proxy, everyone
   * shares one rate limit; set too wide, people can fake their IP to avoid it.
   * Production does not start with either: see `lib/proxies.ts`.
   */
  TRUSTED_PROXIES: z.string().default(''),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  SMTP_URL: z.string().min(1),
  MAIL_FROM: z.string().default('BookPadel <no-reply@bookpadel.local>'),
  /** Pictures. Anyone can open these files. */
  UPLOADS_DIR: z.string().default('/data/uploads'),
  /** Invoices. Must never be inside UPLOADS_DIR. */
  PRIVATE_DIR: z.string().default('/data/private'),
  COOKIE_SECURE: flag.default(true),
  SEED_DEMO: flag.default(false),
  /** Where people write about their personal data. The data download names it. */
  PRIVACY_EMAIL: optional.pipe(z.email().optional()),
  /** For the hashes of barred addresses. Production does not start with the default: `modules/deletion/barred.ts`. */
  EMAIL_HASH_KEY: z.string().default(DEVELOPMENT_KEY),
  /** Without it, payments are simulated in development and not offered in production. */
  STRIPE_SECRET_KEY: optional,
  STRIPE_WEBHOOK_SECRET: optional,
  /** For tests against a stand-in for Stripe, such as http://stripe-mock:12111. */
  STRIPE_API_URL: optional,
  /**
   * Logging in with Google. Create an OAuth client of type "Web application" in the Google Cloud Console
   * and add `${APP_URL}/api/auth/google/callback` as an authorised redirect URI. Without both, the button
   * is still shown and explains that this is not set up.
   */
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
  /** Only for tests, against a stand-in for Google. */
  GOOGLE_DISCOVERY_URL: z.url().default('https://accounts.google.com/.well-known/openid-configuration'),
  /** The tax office's open web services, for looking up companies. Needs no account. */
  ANAF_PUBLIC_URL: z.url().default('https://webservicesp.anaf.ro'),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    throw new Error(`Invalid environment configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
