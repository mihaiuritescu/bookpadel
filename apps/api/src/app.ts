import { mkdir } from 'node:fs/promises';
import fastifyCookie from '@fastify/cookie';
import fastifyHelmet from '@fastify/helmet';
import fastifyMultipart from '@fastify/multipart';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { IMAGE_MAX_BYTES, type ApiErrorBody, type ContactInfo, type ErrorCode } from '@bookpadel/shared';
import { sql } from 'drizzle-orm';
import Fastify, { type FastifyError, type FastifyServerOptions } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import type { Redis } from 'ioredis';
import type { Config } from './config.ts';
import type { Db } from './db/client.ts';
import { AppError, forbidden } from './errors.ts';
import { ImageStore } from './lib/images.ts';
import { BackgroundTasks } from './lib/background.ts';
import { SafeLogController, withSafeLogging } from './lib/logging.ts';
import { Realtime } from './lib/realtime.ts';
import { withoutDeleted, type Mailer } from './lib/mailer.ts';
import { PdfFiles } from './lib/pdf-files.ts';
import { checkTrustedProxies } from './lib/proxies.ts';
import { adminRoutes } from './modules/admin/routes.ts';
import { authRoutes } from './modules/auth/routes.ts';
import { GoogleLogin } from './modules/auth/google.ts';
import { googleRoutes } from './modules/auth/google-routes.ts';
import { AuthService } from './modules/auth/service.ts';
import { bookingRoutes, calendarRoutes } from './modules/bookings/routes.ts';
import { BookingService } from './modules/bookings/service.ts';
import { ClubDirectory } from './modules/clubs/directory.ts';
import { publicClubRoutes } from './modules/clubs/public-routes.ts';
import { chatRoutes, inboxRoutes } from './modules/chat/routes.ts';
import { ChatService } from './modules/chat/service.ts';
import { clubRoutes } from './modules/clubs/routes.ts';
import { ClubService } from './modules/clubs/service.ts';
import { deletionRoutes } from './modules/deletion/routes.ts';
import { BarredAddresses, checkEmailHashKey } from './modules/deletion/barred.ts';
import { Retention } from './modules/deletion/retention.ts';
import { UnusedAccounts } from './modules/deletion/unused.ts';
import { adminDataRequestRoutes, dataRequestRoutes } from './modules/data-requests/routes.ts';
import { DataRequests } from './modules/data-requests/service.ts';
import { AccountDeletion } from './modules/deletion/service.ts';
import { exportRoutes } from './modules/export/routes.ts';
import { DataExport } from './modules/export/service.ts';
import { inviteLinkRoutes, matchRoutes } from './modules/matches/routes.ts';
import { resultRoutes } from './modules/results/routes.ts';
import { Ratings } from './modules/results/ratings.ts';
import { ResultService } from './modules/results/service.ts';
import { waitlistRoutes } from './modules/waitlist/routes.ts';
import { WaitlistService } from './modules/waitlist/service.ts';
import { MatchService } from './modules/matches/service.ts';
import { meRoutes } from './modules/me/routes.ts';
import { NotificationService } from './modules/notifications/service.ts';
import { BillingService } from './modules/invoices/billing.ts';
import { CompanyRegister } from './modules/invoices/company-register.ts';
import { InvoiceRequests } from './modules/invoices/requests.ts';
import { billingRoutes, clubInvoiceRoutes, invoiceRoutes } from './modules/invoices/routes.ts';
import { clubPaymentRoutes, simulatedPaymentRoutes, stripeWebhookRoutes } from './modules/payments/routes.ts';
import { PaymentService, type Providers } from './modules/payments/service.ts';
import { SimulatedProvider } from './modules/payments/simulated.ts';
import { StripeProvider } from './modules/payments/stripe.ts';
import { socialRoutes } from './modules/social/routes.ts';
import { SocialService } from './modules/social/service.ts';
import { sessionPlugin } from './plugins/session.ts';

export interface AppDeps {
  config: Config;
  db: Db;
  redis: Redis;
  mailer: Mailer;
  logger?: FastifyServerOptions['logger'];
}

declare module 'fastify' {
  interface FastifyInstance {
    background: BackgroundTasks;
    payments: PaymentService;
    invoices: InvoiceRequests;
    deletion: AccountDeletion;
    retention: Retention;
    unusedAccounts: UnusedAccounts;
    results: ResultService;
    waitlist: WaitlistService;
    /** Lets tests break a payment on purpose. */
    simulatedPayments: SimulatedProvider;
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function isSameOrigin(origin: string, host: string): boolean {
  return URL.canParse(origin) && new URL(origin).host === host;
}

function isStripeError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && String((error as { type?: unknown }).type).startsWith('Stripe');
}

function toErrorBody(error: FastifyError | AppError): { status: number; body: ApiErrorBody } {
  const respond = (status: number, code: ErrorCode, fields?: Record<string, string>) => ({
    status,
    body: { error: { code, ...(fields && { fields }) } },
  });
  if (error instanceof AppError) return respond(error.statusCode, error.code, error.fields);
  if (hasZodFastifySchemaValidationErrors(error)) {
    const fields: Record<string, string> = {};
    for (const issue of error.validation) {
      // Keep the first problem per field; it is the most basic one.
      fields[issue.instancePath.slice(1).replaceAll('/', '.')] ??= issue.message ?? 'invalid';
    }
    return respond(400, 'validation_failed', fields);
  }
  if (error.code === 'FST_REQ_FILE_TOO_LARGE') return respond(413, 'image_too_large');
  // Stripe's errors carry its own HTTP status. A 4xx from Stripe is not the person's mistake:
  // it must not read as "check your input", and it must reach the log (only 5xx is logged).
  if (isStripeError(error)) return respond(502, 'payment_provider_failed');
  const status = error.statusCode ?? 500;
  if (status === 429) return respond(429, 'rate_limited');
  if (status >= 400 && status < 500) return respond(status, 'validation_failed');
  return respond(500, 'internal');
}

export async function buildApp({ config, db, redis, mailer: anyMailer, logger = true }: AppDeps) {
  const mailer = withoutDeleted(anyMailer);
  if (config.NODE_ENV === 'production') {
    checkTrustedProxies(config.TRUSTED_PROXIES);
    checkEmailHashKey(config.EMAIL_HASH_KEY);
  }
  const app = Fastify({
    logger: withSafeLogging(logger),
    logController: new SafeLogController(),
    trustProxy: config.TRUSTED_PROXIES || false,
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.setErrorHandler((error: FastifyError | AppError, request, reply) => {
    const { status, body } = toErrorBody(error);
    if (status >= 500) request.log.error({ err: error }, 'Request failed');
    return reply.code(status).send(body);
  });
  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send({ error: { code: 'not_found' } } satisfies ApiErrorBody),
  );

  await app.register(fastifyHelmet);
  await app.register(fastifyCookie);
  await app.register(fastifyRateLimit, { redis, nameSpace: 'rate-limit:', max: 300, timeWindow: '1 minute' });
  await app.register(fastifyMultipart, { limits: { fileSize: IMAGE_MAX_BYTES, files: 1, fields: 0 } });

  // Browsers always send Origin with state-changing requests. Together with the
  // SameSite cookie this blocks requests forged by other websites.
  app.addHook('onRequest', async (request) => {
    const { origin } = request.headers;
    if (!SAFE_METHODS.has(request.method) && origin && !isSameOrigin(origin, request.host)) {
      throw forbidden();
    }
  });

  await mkdir(config.UPLOADS_DIR, { recursive: true });
  await app.register(fastifyStatic, {
    root: config.UPLOADS_DIR,
    prefix: '/api/uploads/',
    index: false,
    // File names are random and never reused.
    immutable: true,
    maxAge: '365d',
  });

  await app.register(sessionPlugin, { db, redis, config });

  app.get('/api/health', { logLevel: 'warn' }, async () => {
    await Promise.all([db.execute(sql`select 1`), redis.ping()]);
    return { status: 'ok' };
  });

  const background = new BackgroundTasks(app.log);
  app.decorate('background', background);
  app.addHook('onClose', () => background.idle());

  const images = new ImageStore(config.UPLOADS_DIR);
  const clubs = new ClubService(db, mailer, config, background);
  const realtime = new Realtime();
  realtime.attach(app);
  const notifications = new NotificationService(db, realtime);
  const chat = new ChatService(db, realtime);
  const social = new SocialService(db, chat, notifications, realtime, background);
  const simulated = new SimulatedProvider(redis, config.APP_URL);
  const stripe = config.STRIPE_SECRET_KEY
    ? new StripeProvider(config.STRIPE_SECRET_KEY, config.APP_URL, config.STRIPE_API_URL)
    : null;
  // Pretend payments must never be offered to real people.
  const canSimulate = !stripe && config.NODE_ENV !== 'production';
  const providers: Providers = {
    current: stripe ?? (canSimulate ? simulated : null),
    mode: stripe ? 'stripe' : canSimulate ? 'simulated' : 'off',
    of: (account) => (account.startsWith('sim_') ? simulated : stripe),
  };
  const billing = new BillingService(db);
  const payments = new PaymentService(
    db, providers, mailer, config, background, realtime, notifications, billing, app.log,
  );
  app.decorate('payments', payments);
  app.decorate('simulatedPayments', simulated);
  const pdfs = new PdfFiles(config.PRIVATE_DIR);
  const invoices = new InvoiceRequests(
    db, billing, pdfs, mailer, config, background, realtime, notifications, app.log,
  );
  app.decorate('invoices', invoices);
  const matches = new MatchService(db, mailer, config, background, realtime, notifications, chat, payments);
  const bookings = new BookingService(db, mailer, config, background, matches, payments, billing);
  const barred = new BarredAddresses(db, config.EMAIL_HASH_KEY);
  const auth = new AuthService(db, mailer, config, barred);
  const deletion = new AccountDeletion(db, config, mailer, images, background, realtime, bookings, matches, payments, barred, app.log);
  app.decorate('deletion', deletion);
  await app.register(deletionRoutes, { prefix: '/api/me/deletion', deletion });
  await app.register(authRoutes, { prefix: '/api/auth', db, auth, background, realtime });
  await app.register(googleRoutes, { prefix: '/api/auth/google', db, config, google: new GoogleLogin(db, redis, config, barred) });
  await app.register(meRoutes, { prefix: '/api/me', db, images });
  app.decorate('retention', new Retention(db, pdfs, app.log));
  app.decorate('unusedAccounts', new UnusedAccounts(db, config, mailer, deletion, app.log));
  const exports = new DataExport(db, config, images, pdfs, matches, chat, social);
  await app.register(exportRoutes, {
    prefix: '/api/me/export',
    redis,
    config,
    exports,
  });
  const requests = new DataRequests(db, config, mailer, deletion, barred);
  await app.register(dataRequestRoutes, { prefix: '/api/data-request', db, redis, config, requests, exports });
  await app.register(adminDataRequestRoutes, { prefix: '/api/admin/data-requests', requests });
  app.get('/api/contact', async (): Promise<ContactInfo> => ({ privacyEmail: config.PRIVACY_EMAIL ?? null }));
  await app.register(clubRoutes, { prefix: '/api/club', clubs, images });
  await app.register(publicClubRoutes, { prefix: '/api/clubs', directory: new ClubDirectory(db, payments) });
  await app.register(bookingRoutes, { prefix: '/api/bookings', bookings, matches, payments });
  await app.register(calendarRoutes, { prefix: '/api/club', bookings });
  await app.register(adminRoutes, { prefix: '/api/admin', clubs, social });
  await app.register(matchRoutes, { prefix: '/api/matches', matches });
  const results = new ResultService(db, notifications, background, realtime, new Ratings(db, app.log), app.log);
  app.decorate('results', results);
  const waitlist = new WaitlistService(db, mailer, config, notifications, app.log);
  app.decorate('waitlist', waitlist);
  await app.register(waitlistRoutes, { prefix: '/api/waitlist', waitlist });
  await app.register(resultRoutes, { prefix: '/api', results, matches, db });
  await app.register(inviteLinkRoutes, { prefix: '/api/invite-links', matches });
  await app.register(socialRoutes, { prefix: '/api/players', social });
  await app.register(chatRoutes, { prefix: '/api/conversations', chat });
  await app.register(inboxRoutes, { prefix: '/api/inbox', db, chat, notifications, payments });
  await app.register(clubPaymentRoutes, { prefix: '/api/club/payments', payments });
  await app.register(clubInvoiceRoutes, { prefix: '/api/club/invoices', invoices });
  await app.register(invoiceRoutes, { prefix: '/api/invoices', invoices });
  await app.register(billingRoutes, {
    prefix: '/api/billing',
    billing,
    register: new CompanyRegister(config.ANAF_PUBLIC_URL, app.log),
  });
  if (canSimulate) await app.register(simulatedPaymentRoutes, { prefix: '/api/simulated-payments', simulated });
  if (stripe && config.STRIPE_WEBHOOK_SECRET) {
    await app.register(stripeWebhookRoutes, {
      prefix: '/api/stripe',
      stripe,
      payments,
      secret: config.STRIPE_WEBHOOK_SECRET,
    });
  }

  return app;
}
