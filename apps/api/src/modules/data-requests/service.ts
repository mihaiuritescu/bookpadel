import type { AdminDataAccount, DataRequestDeleteInput, DeletionPlan } from '@bookpadel/shared';
import { and, eq, gt, ne } from 'drizzle-orm';
import type { Config } from '../../config.ts';
import type { Db } from '../../db/client.ts';
import { authTokens, users } from '../../db/schema.ts';
import { AppError, notFound } from '../../errors.ts';
import { dataRequestMail } from '../../lib/data-request-emails.ts';
import type { Mailer } from '../../lib/mailer.ts';
import { hashToken, randomToken } from '../../lib/secrets.ts';
import type { UserRow } from '../../plugins/session.ts';
import type { BarredAddresses } from '../deletion/barred.ts';
import type { AccountDeletion } from '../deletion/service.ts';
import { fullName } from '../social/players.ts';

const LINK_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * For suspended players, who cannot log in but keep their rights. An admin only sends a link to
 * the account's own address: that proves who asks, and no admin sees anyone's data.
 */
export class DataRequests {
  constructor(
    private readonly db: Db,
    private readonly config: Config,
    private readonly mailer: Mailer,
    private readonly deletion: AccountDeletion,
    private readonly barredAddresses: BarredAddresses,
  ) {}

  async lookUp(email: string): Promise<AdminDataAccount> {
    const user = await this.byEmail(email);
    const barred = await this.barredAddresses.find(email);
    return {
      account: user
        ? {
            name: fullName(user),
            role: user.role,
            isSuspended: user.status === 'suspended',
            createdAt: user.createdAt.toISOString(),
          }
        : null,
      barred: barred && { since: barred.since.toISOString(), until: barred.until.toISOString(), reason: barred.reason },
    };
  }

  async sendLink(email: string): Promise<void> {
    const user = await this.byEmail(email);
    // Everyone else can log in and do it themselves.
    if (user?.role !== 'player' || user.status !== 'suspended') throw notFound();
    const token = randomToken();
    await this.db.insert(authTokens).values({
      userId: user.id,
      type: 'data_request',
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + LINK_DAYS * DAY_MS),
    });
    // After the "#", which browsers never send to servers.
    const link = `${this.config.APP_URL}/data-request#${new URLSearchParams({ token })}`;
    await this.mailer.send({ to: user.email, ...dataRequestMail(user.locale, user.firstName, link) });
  }

  allow(email: string): Promise<void> {
    return this.barredAddresses.allow(email);
  }

  /** Whose link it is, while they are suspended. */
  async userOf(token: string): Promise<UserRow> {
    const [row] = await this.db
      .select({ user: users })
      .from(authTokens)
      .innerJoin(users, eq(users.id, authTokens.userId))
      .where(
        and(
          eq(authTokens.tokenHash, hashToken(token)),
          eq(authTokens.type, 'data_request'),
          gt(authTokens.expiresAt, new Date()),
          eq(users.status, 'suspended'),
        ),
      );
    if (!row) throw new AppError(400, 'token_invalid');
    return row.user;
  }

  async plan(token: string): Promise<DeletionPlan> {
    return this.deletion.plan((await this.userOf(token)).id);
  }

  async delete({ token, version, deleteMessages }: DataRequestDeleteInput): Promise<void> {
    await this.deletion.deleteSuspended(await this.userOf(token), version, deleteMessages);
  }

  private async byEmail(email: string): Promise<UserRow | undefined> {
    const [user] = await this.db
      .select()
      .from(users)
      .where(and(eq(users.email, email), ne(users.status, 'deleted')));
    return user;
  }
}
