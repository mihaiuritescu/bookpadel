import type { LoginInput, RegisterInput } from '@bookpadel/shared';
import { and, eq, gt, lt, ne, sql } from 'drizzle-orm';
import type { Config } from '../../config.ts';
import { isDuplicateKeyError, type Db } from '../../db/client.ts';
import { authTokens, pendingRegistrations, playerProfiles, users } from '../../db/schema.ts';
import { AppError } from '../../errors.ts';
import { accountExistsMail, completeRegistrationMail, resetPasswordMail } from '../../lib/email-templates.ts';
import type { Mailer } from '../../lib/mailer.ts';
import { hashPassword, verifyPassword } from '../../lib/passwords.ts';
import { hashToken, randomToken } from '../../lib/secrets.ts';
import { addressBarredMail } from '../../lib/data-request-emails.ts';
import type { UserRow } from '../../plugins/session.ts';
import type { BarredAddresses } from '../deletion/barred.ts';

const HOUR_MS = 60 * 60 * 1000;

export class AuthService {
  constructor(
    private readonly db: Db,
    private readonly mailer: Mailer,
    private readonly config: Config,
    private readonly barredAddresses: BarredAddresses,
  ) {}

  /**
   * Only sends an email; the account is created when its link is used. That way
   * the form never reveals who has an account, every address is proven, and
   * nobody can prepare an account with a password of theirs for someone else.
   */
  async requestRegistration({ accountType, ...details }: RegisterInput): Promise<void> {
    const existing = await this.findByEmail(details.email);
    if (existing) {
      const mail = accountExistsMail(existing.locale, existing.firstName, `${this.config.APP_URL}/login`);
      await this.mailer.send({ to: existing.email, ...mail });
      return;
    }
    if (await this.barredAddresses.find(details.email)) {
      const { APP_URL, PRIVACY_EMAIL } = this.config;
      await this.mailer.send({
        to: details.email,
        ...addressBarredMail(details.locale, details.firstName, APP_URL, PRIVACY_EMAIL),
      });
      return;
    }
    const now = Date.now();
    await this.db.delete(pendingRegistrations).where(lt(pendingRegistrations.expiresAt, new Date(now)));
    const token = randomToken();
    await this.db.insert(pendingRegistrations).values({
      ...details,
      role: accountType,
      tokenHash: hashToken(token),
      expiresAt: new Date(now + 24 * HOUR_MS),
    });
    const link = this.emailLink('/complete-registration', token, details.email);
    await this.mailer.send({
      to: details.email,
      ...completeRegistrationMail(details.locale, details.firstName, link),
    });
  }

  async completeRegistration(token: string, password: string): Promise<UserRow> {
    // Cheap, and first: hashing for made-up links would let anyone keep the server busy.
    const [known] = await this.db.select({ id: pendingRegistrations.id }).from(pendingRegistrations).where(validRegistration(token));
    if (!known) throw new AppError(400, 'token_invalid');
    const passwordHash = await hashPassword(password);
    try {
      return await this.db.transaction(async (tx) => {
        // Again, under the lock: this is the check that counts.
        const [pending] = await tx.select().from(pendingRegistrations).where(validRegistration(token)).for('update');
        if (!pending) throw new AppError(400, 'token_invalid');
        const { email, role, firstName, lastName, locale } = pending;
        // A link from before the address was barred.
        if (await this.barredAddresses.find(email)) throw new AppError(400, 'token_invalid');
        const [created] = await tx
          .insert(users)
          .values({ email, role, firstName, lastName, locale, passwordHash })
          .$returningId();
        if (role === 'player') await tx.insert(playerProfiles).values({ userId: created!.id });
        await tx.delete(pendingRegistrations).where(eq(pendingRegistrations.email, email));
        const [user] = await tx.select().from(users).where(eq(users.id, created!.id));
        return user!;
      });
    } catch (error) {
      // Another link for the same address was used first.
      if (isDuplicateKeyError(error)) throw new AppError(400, 'token_invalid');
      throw error;
    }
  }

  async login({ email, password }: LoginInput): Promise<UserRow> {
    const user = await this.findByEmail(email);
    const valid = await verifyPassword(user?.passwordHash ?? undefined, password);
    if (!user || !valid) throw new AppError(401, 'invalid_credentials');
    if (user.status !== 'active') throw new AppError(403, 'account_suspended');
    return user;
  }

  async requestPasswordReset(email: string): Promise<void> {
    const user = await this.findByEmail(email);
    if (!user || user.status !== 'active') return;
    const token = randomToken();
    await this.db.insert(authTokens).values({
      userId: user.id,
      type: 'reset_password',
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + HOUR_MS),
    });
    const link = this.emailLink('/reset-password', token, user.email);
    await this.mailer.send({ to: user.email, ...resetPasswordMail(user.locale, user.firstName, link) });
  }

  /** Returns whose password it was. */
  async resetPassword(token: string, password: string): Promise<string> {
    const [known] = await this.db.select({ id: authTokens.id }).from(authTokens).where(validReset(token));
    if (!known) throw new AppError(400, 'token_invalid');
    const passwordHash = await hashPassword(password);
    return this.db.transaction(async (tx) => {
      // Again, under the lock: the link works once.
      const [row] = await tx.select({ userId: authTokens.userId }).from(authTokens).where(validReset(token)).for('update');
      if (!row) throw new AppError(400, 'token_invalid');
      await tx.delete(authTokens).where(eq(authTokens.userId, row.userId));
      await tx
        .update(users)
        // Someone who asks for a new password is using the account.
        .set({ passwordHash, sessionEpoch: sql`${users.sessionEpoch} + 1`, lastActiveAt: new Date(), inactivityWarnedAt: null })
        .where(eq(users.id, row.userId));
      return row.userId;
    });
  }

  /** Logs out every session, including the current one. Returns the updated user. */
  async changePassword(user: UserRow, currentPassword: string, newPassword: string): Promise<UserRow> {
    if (!(await verifyPassword(user.passwordHash ?? undefined, currentPassword))) {
      throw new AppError(400, 'wrong_password');
    }
    const passwordHash = await hashPassword(newPassword);
    return this.db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ passwordHash, sessionEpoch: sql`${users.sessionEpoch} + 1` })
        .where(eq(users.id, user.id));
      // Reset links requested earlier must not undo this change.
      await tx.delete(authTokens).where(eq(authTokens.userId, user.id));
      const [updated] = await tx.select().from(users).where(eq(users.id, user.id));
      return updated!;
    });
  }

  private async findByEmail(email: string): Promise<UserRow | undefined> {
    const [user] = await this.db.select().from(users).where(and(eq(users.email, email), ne(users.status, 'deleted')));
    return user;
  }

  /**
   * The secret sits after the "#", which browsers never send to servers. The
   * address is only there so password managers know which account it is for.
   */
  private emailLink(path: string, token: string, email: string): string {
    return `${this.config.APP_URL}${path}#${new URLSearchParams({ token, email })}`;
  }
}

const validRegistration = (token: string) =>
  and(eq(pendingRegistrations.tokenHash, hashToken(token)), gt(pendingRegistrations.expiresAt, new Date()));

const validReset = (token: string) =>
  and(eq(authTokens.tokenHash, hashToken(token)), eq(authTokens.type, 'reset_password'), gt(authTokens.expiresAt, new Date()));
