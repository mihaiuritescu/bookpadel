import type {
  BillingCompany,
  BillingDetails,
  BillingPerson,
  BillTo,
  ClubInvoicingInput,
  ClubInvoicingResponse,
  InvoiceBuyer,
} from '@bookpadel/shared';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { isDuplicateKeyError, transactionWithRetry, type Db, type Transaction } from '../../db/client.ts';
import { billingDetails, clubInvoicing, clubs } from '../../db/schema.ts';
import { AppError, notFound } from '../../errors.ts';
import type { UserRow } from '../../plugins/session.ts';
import { fullName } from '../social/players.ts';

/** Who sells and who buys: what has to be known before an invoice can exist. */
export class InvoiceDetails {
  constructor(private readonly db: Db) {}

  // ---- Players

  async ofPlayer(userId: string, db: Db | Transaction = this.db): Promise<BillingDetails> {
    const [row] = await db.select().from(billingDetails).where(eq(billingDetails.userId, userId));
    return { person: row?.person ?? null, company: row?.company ?? null };
  }

  async savePlayer(
    userId: string,
    changes: { person?: BillingPerson; company?: BillingCompany | null },
  ): Promise<BillingDetails> {
    await this.db.insert(billingDetails).values({ userId, ...changes }).onDuplicateKeyUpdate({ set: changes });
    return this.ofPlayer(userId);
  }

  /** Null where the club gives no invoices. Otherwise what will be on it, whatever changes later. */
  async buyerFor(tx: Transaction, clubId: string, user: UserRow, billTo: BillTo): Promise<InvoiceBuyer | null> {
    if (!(await this.activeAmong([clubId], tx)).has(clubId)) return null;
    const { person, company } = await this.ofPlayer(user.id, tx);
    if (billTo === 'company' && company) return { type: 'company', ...company };
    if (billTo === 'person' && person) return { type: 'person', name: fullName(user), ...person };
    throw new AppError(409, 'billing_needed');
  }

  // ---- Clubs

  /** Which of these clubs give invoices for online payments. */
  async activeAmong(clubIds: string[], db: Db | Transaction = this.db): Promise<Set<string>> {
    if (clubIds.length === 0) return new Set();
    const rows = await db
      .select({ clubId: clubInvoicing.clubId })
      .from(clubInvoicing)
      .where(and(inArray(clubInvoicing.clubId, clubIds), isNotNull(clubInvoicing.activeSince)));
    return new Set(rows.map((row) => row.clubId));
  }

  async ofClub(ownerId: string): Promise<ClubInvoicingResponse> {
    const clubId = await this.ownedClubId(this.db, ownerId);
    const [row] = await this.db.select().from(clubInvoicing).where(eq(clubInvoicing.clubId, clubId));
    if (!row) return { details: null, isActive: false };
    const { clubId: _club, activeSince, createdAt: _created, updatedAt: _updated, ...details } = row;
    return { details, isActive: activeSince !== null };
  }

  async saveClub(ownerId: string, input: ClubInvoicingInput): Promise<ClubInvoicingResponse> {
    const details = { ...input, vatRate: input.paysVat ? input.vatRate : null };
    try {
      await transactionWithRetry(this.db, async (tx) => {
        const clubId = await this.ownedClubId(tx, ownerId, true);
        const [row] = await tx.select({ clubId: clubInvoicing.clubId }).from(clubInvoicing).where(eq(clubInvoicing.clubId, clubId));
        // Not "insert or update": a clash with another club's series would change that club.
        if (row) await tx.update(clubInvoicing).set(details).where(eq(clubInvoicing.clubId, clubId));
        else await tx.insert(clubInvoicing).values({ clubId, ...details });
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) throw new AppError(409, 'series_taken');
      throw error;
    }
    return this.ofClub(ownerId);
  }

  private async ownedClubId(db: Db | Transaction, ownerId: string, lock = false): Promise<string> {
    const query = db.select({ id: clubs.id }).from(clubs).where(eq(clubs.ownerId, ownerId));
    const [club] = await (lock ? query.for('update') : query);
    if (!club) throw notFound();
    return club.id;
  }
}
