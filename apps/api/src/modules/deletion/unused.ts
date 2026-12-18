import { and, eq, isNotNull, isNull, lte } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Config } from '../../config.ts';
import type { Db } from '../../db/client.ts';
import { users } from '../../db/schema.ts';
import { unusedWarningMail } from '../../lib/deletion-emails.ts';
import type { Mailer } from '../../lib/mailer.ts';
import { daysBefore, UNUSED_YEARS, WARNING_DAYS, yearsBefore } from './periods.ts';
import type { AccountDeletion } from './service.ts';

const EVERY_MS = 60 * 60 * 1000;
const BATCH = 50;

type Account = Pick<typeof users.$inferSelect, 'role' | 'status' | 'lastActiveAt' | 'inactivityWarnedAt'>;

/** Not used for 3 years, and warned at least a month ago. Only players: clubs and admins ask by email. */
export function isUnused(account: Account, now: Date): boolean {
  return (
    account.role === 'player' &&
    account.status === 'active' &&
    account.lastActiveAt <= yearsBefore(now, UNUSED_YEARS) &&
    account.inactivityWarnedAt !== null &&
    account.inactivityWarnedAt <= daysBefore(now, WARNING_DAYS)
  );
}

/**
 * Accounts nobody has used for 3 years: a warning by email, a month to answer by logging in, then
 * deleted like any account, with its messages left as they are. Whoever is suspended is not
 * touched: their account is the record of why. Whoever has a booking, a match or money going on
 * is not unused, however long ago they logged in.
 */
export class UnusedAccounts {
  private nextRun = 0;
  private isRunning = false;

  constructor(
    private readonly db: Db,
    private readonly config: Config,
    private readonly mailer: Mailer,
    private readonly deletion: AccountDeletion,
    private readonly log: FastifyBaseLogger,
  ) {}

  /** Called with every check, works once an hour. */
  async tick(): Promise<void> {
    if (Date.now() < this.nextRun) return;
    this.nextRun = Date.now() + EVERY_MS;
    await this.run();
  }

  async run(now = new Date()): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    try {
      await this.warn(now).catch((error: unknown) => this.log.error({ err: error }, 'Could not warn unused accounts'));
      await this.delete(now).catch((error: unknown) => this.log.error({ err: error }, 'Could not delete unused accounts'));
    } finally {
      this.isRunning = false;
    }
  }

  /** Warned from a month before the third year ends, so that the deletion comes after exactly 3 years. */
  private async warn(now: Date): Promise<void> {
    const due = await this.db
      .select()
      .from(users)
      .where(
        and(
          eq(users.role, 'player'),
          eq(users.status, 'active'),
          isNull(users.inactivityWarnedAt),
          lte(users.lastActiveAt, daysBefore(yearsBefore(now, UNUSED_YEARS), -WARNING_DAYS)),
        ),
      )
      .limit(BATCH);
    for (const user of due) {
      // Claimed first, so that two servers do not both write. Given back when the email fails.
      const [claimed] = await this.db
        .update(users)
        .set({ inactivityWarnedAt: now })
        .where(and(eq(users.id, user.id), isNull(users.inactivityWarnedAt), eq(users.lastActiveAt, user.lastActiveAt)));
      if (claimed.affectedRows === 0) continue;
      try {
        const deletionDate = new Date(now.getTime() + WARNING_DAYS * 24 * 60 * 60 * 1000);
        const mail = unusedWarningMail(
          user.locale,
          user.firstName,
          `${this.config.APP_URL}/login`,
          deletionDate.toLocaleDateString(user.locale === 'ro' ? 'ro-RO' : 'en-GB', { dateStyle: 'long', timeZone: 'Europe/Bucharest' }),
          this.config.PRIVACY_EMAIL,
        );
        await this.mailer.send({ to: user.email, ...mail });
      } catch (error) {
        this.log.error({ err: error, userId: user.id }, 'Could not send the warning about an unused account');
        await this.db
          .update(users)
          .set({ inactivityWarnedAt: null })
          .where(and(eq(users.id, user.id), eq(users.inactivityWarnedAt, now)));
      }
    }
  }

  private async delete(now: Date): Promise<void> {
    const due = await this.db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.role, 'player'),
          eq(users.status, 'active'),
          isNotNull(users.inactivityWarnedAt),
          lte(users.inactivityWarnedAt, daysBefore(now, WARNING_DAYS)),
          lte(users.lastActiveAt, yearsBefore(now, UNUSED_YEARS)),
        ),
      )
      .limit(BATCH);
    for (const { id } of due) {
      await this.deletion.deleteUnused(id, now).catch((error: unknown) => this.log.error({ err: error, userId: id }, 'Could not delete an unused account'));
    }
  }
}
