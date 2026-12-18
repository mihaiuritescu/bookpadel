import { z } from 'zod';
import type { UserRole } from './constants.ts';
import { emailSchema, existingPasswordSchema } from './schemas.ts';
import type { ReportReason } from './social.ts';

export interface DeletionMatch {
  id: string;
  clubName: string;
  date: string;
  start: number;
}

/** What deleting the account would do now, by the normal rules. */
export interface DeletionPlan {
  /** Changes when any of it does, so that nobody confirms what they have not seen. */
  version: string;
  /** Bookings of theirs that get cancelled. */
  cancels: (DeletionMatch & {
    /** In bani, of what they paid themselves. */
    refund: number;
    /** In bani, still taken from their saved card. */
    charge: number;
    /** Paid online and past the deadline: nothing comes back. */
    keepsPayment: boolean;
  })[];
  /** Matches of others that they leave. */
  leaves: (DeletionMatch & { refund: number; keepsPayment: boolean })[];
  /** What they owe either way, which deleting does not change. */
  owed: (DeletionMatch & { amount: number })[];
}

export const deleteAccountSchema = z.object({
  password: existingPasswordSchema,
  version: z.string().max(32),
  /** Also takes their messages away from the others. */
  deleteMessages: z.boolean(),
});
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;

/** A deleted player keeps no name: the screens put their own words there. */
export const isDeletedPerson = (person: { firstName: string; lastName: string }) => !person.firstName && !person.lastName;

// ---- Requests of suspended players, who cannot log in

export const dataLookupSchema = z.object({ email: emailSchema });
export type DataLookupInput = z.infer<typeof dataLookupSchema>;

/** What an admin sees for an address. */
export interface AdminDataAccount {
  account: { name: string; role: UserRole; isSuspended: boolean; createdAt: string } | null;
  /** The account with this address was deleted while it was suspended. */
  barred: { since: string; until: string; reason: ReportReason | null } | null;
}

const linkTokenSchema = z.string().min(20).max(200);
export const dataRequestSchema = z.object({ token: linkTokenSchema });
export const dataRequestDeleteSchema = z.object({ token: linkTokenSchema, version: z.string().max(32), deleteMessages: z.boolean() });
export type DataRequestDeleteInput = z.infer<typeof dataRequestDeleteSchema>;

/** Where to write about personal data. Null until the operator set it. */
export interface ContactInfo {
  privacyEmail: string | null;
}
