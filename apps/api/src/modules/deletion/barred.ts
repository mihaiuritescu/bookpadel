import { createHmac } from 'node:crypto';
import { and, desc, eq, gt } from 'drizzle-orm';
import type { Db, Transaction } from '../../db/client.ts';
import { barredAddresses, reports } from '../../db/schema.ts';
import { BARRED_YEARS, yearsAfter } from './periods.ts';

/**
 * Addresses of players who deleted their account while suspended, so that deleting is no way
 * around a suspension. Only a keyed hash: without the key nobody can test addresses against it.
 */
export class BarredAddresses {
  constructor(
    private readonly db: Db,
    private readonly key: string,
  ) {}

  async add(tx: Transaction, userId: string, email: string, at: Date): Promise<void> {
    const [report] = await tx
      .select({ reason: reports.reason })
      .from(reports)
      .where(eq(reports.reportedId, userId))
      .orderBy(desc(reports.createdAt))
      .limit(1);
    const values = { reason: report?.reason ?? null, since: at, until: yearsAfter(at, BARRED_YEARS) };
    await tx
      .insert(barredAddresses)
      .values({ emailHash: this.hash(email), ...values })
      .onDuplicateKeyUpdate({ set: values });
  }

  async find(email: string) {
    const [row] = await this.db
      .select()
      .from(barredAddresses)
      .where(and(eq(barredAddresses.emailHash, this.hash(email)), gt(barredAddresses.until, new Date())));
    return row ?? null;
  }

  async allow(email: string): Promise<void> {
    await this.db.delete(barredAddresses).where(eq(barredAddresses.emailHash, this.hash(email)));
  }

  private hash(email: string): string {
    return createHmac('sha256', this.key).update(email.trim().toLowerCase()).digest('hex');
  }
}

const SHORTEST_KEY = 32;

export function checkEmailHashKey(key: string): void {
  if (key.length < SHORTEST_KEY || key === DEVELOPMENT_KEY) {
    throw new Error(`EMAIL_HASH_KEY must be set in production, to at least ${SHORTEST_KEY} random characters. See "Production" in README.md.`);
  }
}

export const DEVELOPMENT_KEY = 'only-for-development-not-for-production';
