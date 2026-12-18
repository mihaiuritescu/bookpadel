import { z } from 'zod';
import { existingPasswordSchema } from './schemas.ts';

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
