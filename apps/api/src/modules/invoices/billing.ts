import type { BillingCompany, BillingDetails, BillingPerson, BillTo, InvoiceBuyer } from '@bookpadel/shared';
import { eq } from 'drizzle-orm';
import type { Db, Transaction } from '../../db/client.ts';
import { billingDetails } from '../../db/schema.ts';
import { AppError } from '../../errors.ts';
import type { UserRow } from '../../plugins/session.ts';
import { fullName } from '../social/players.ts';

/** What players want on their invoices. */
export class BillingService {
  constructor(private readonly db: Db) {}

  async get(userId: string, db: Db | Transaction = this.db): Promise<BillingDetails> {
    const [row] = await db.select().from(billingDetails).where(eq(billingDetails.userId, userId));
    return { person: row?.person ?? null, company: row?.company ?? null };
  }

  async save(
    userId: string,
    changes: { person?: BillingPerson; company?: BillingCompany | null },
  ): Promise<BillingDetails> {
    await this.db.insert(billingDetails).values({ userId, ...changes }).onDuplicateKeyUpdate({ set: changes });
    return this.get(userId);
  }

  /** What will be on the invoice, whatever changes in the profile later. Null without an invoice. */
  async buyer(tx: Transaction, user: UserRow, billTo: BillTo): Promise<InvoiceBuyer | null> {
    if (billTo === 'none') return null;
    const { person, company } = await this.get(user.id, tx);
    if (billTo === 'company' && company) return { type: 'company', ...company };
    if (billTo === 'person' && person) return { type: 'person', name: fullName(user), ...person };
    throw new AppError(409, 'billing_needed');
  }
}
