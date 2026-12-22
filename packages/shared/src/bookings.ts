import { z } from 'zod';
import type { ClubDetails } from './clubs.ts';
import type { FreeStart, WaitableTime } from './availability.ts';
import { BILL_TO } from './invoices.ts';
import type { PlayerSummary } from './social.ts';
import { PAYMENT_MODES, type MatchPayment } from './payments.ts';
import { COUNTIES, COURT_TYPES, DAY_MINUTES, DURATIONS, SLOT_MINUTES, type County } from './constants.ts';

const startMinute = z
  .number()
  .int()
  .min(0)
  .max(DAY_MINUTES - SLOT_MINUTES)
  .multipleOf(SLOT_MINUTES);
const optionalText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z.string().trim().max(max, 'text_too_long').nullable(),
  );

export const clubSearchSchema = z.object({
  /** Part of the club's name or town. */
  q: z.string().trim().max(80).optional(),
  county: z.enum(Object.keys(COUNTIES) as [County, ...County[]]).optional(),
  type: z.enum(COURT_TYPES).optional(),
  date: z.iso.date().optional(),
  /** Only the player's favourite clubs. */
  favourites: z.literal('1').optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
});
export type ClubSearchInput = z.input<typeof clubSearchSchema>;
export const CLUBS_PER_PAGE = 20;

export const createBookingSchema = z.object({
  courtId: z.string().max(36),
  date: z.iso.date(),
  start: startMinute,
  duration: z.literal(DURATIONS),
  /** What the player saw. The booking is refused if it costs something else by now. */
  expectedPrice: z.number().int().min(0),
  payment: z.enum(PAYMENT_MODES),
  /** Only for online payments. */
  billTo: z.enum(BILL_TO).default('none'),
  /** An earlier match whose players should be invited again. */
  inviteFrom: z.string().max(36).optional(),
});
export type CreateBookingInput = z.output<typeof createBookingSchema>;

export const BOOKING_KINDS = ['player', 'manual', 'block'] as const;
export type BookingKind = (typeof BOOKING_KINDS)[number];
/** `pending`: the court is kept while someone pays. `expired`: they did not. */
export const BOOKING_STATUSES = ['pending', 'confirmed', 'cancelled', 'expired'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
export const CANCELLED_BY = ['player', 'club'] as const;

const entryTime = {
  courtId: z.string().max(36),
  date: z.iso.date(),
  start: startMinute,
  duration: z.number().int().min(SLOT_MINUTES, 'time_order').max(DAY_MINUTES).multipleOf(SLOT_MINUTES),
};

/** What a club adds to its own calendar: a phone or walk-in booking, or time when a court cannot be used. */
export const calendarEntrySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('manual'),
    ...entryTime,
    customerName: z.string('required').trim().min(1, 'required').max(120, 'text_too_long'),
    customerPhone: optionalText(30),
    note: optionalText(200),
    /** In bani. */
    price: z.number('amount_invalid').int('amount_invalid').min(0, 'amount_invalid').max(10_000_000, 'amount_invalid').nullable(),
  }),
  z.object({ kind: z.literal('block'), ...entryTime, note: optionalText(200) }),
]);
export type CalendarEntryInput = z.infer<typeof calendarEntrySchema>;

export const clubCancelSchema = z.object({ reason: optionalText(300) });

export interface ClubCard {
  id: string;
  name: string;
  city: string;
  county: County;
  coverUrl: string | null;
  courts: { single: number; double: number };
  /** Lowest hourly price in bani, for the searched court type. */
  priceFrom: number | null;
  /** Free start times on the searched date. */
  starts: number[];
  /** Always false for visitors and accounts that are not players. */
  isFavourite: boolean;
}

export interface ClubSearchResponse {
  date: string;
  clubs: ClubCard[];
  hasMore: boolean;
}

/** What anyone can see about an approved club. */
export type PublicClub = Omit<ClubDetails, 'status' | 'statusNote' | 'priceRules'> & {
  accepts: { online: boolean; atClub: boolean };
  isFavourite: boolean;
  /** Friends of the player who played here lately or have a match booked. Empty for everyone else. */
  friendsHere: PlayerSummary[];
};

export interface AvailabilityResponse {
  date: string;
  courts: { courtId: string; starts: FreeStart[] }[];
  /** Times that are priced but have no free court: a player can wait for one to be given back. */
  full: WaitableTime[];
}

export interface BookingTime {
  id: string;
  status: BookingStatus;
  startsAt: string;
  /** The club's local date and time. */
  date: string;
  start: number;
  duration: number;
  /** In bani. */
  price: number | null;
}

export interface CalendarEntry extends BookingTime {
  kind: BookingKind;
  courtId: string;
  customerName: string | null;
  /** A phone number, or the email address of a player with an account. */
  customerContact: string | null;
  note: string | null;
  /** Who plays besides the person who booked. */
  players: string[];
  /** Only for bookings made by players. */
  payment: Pick<MatchPayment, 'mode' | 'state' | 'paid' | 'outstanding'> | null;
}

/** How many players wait for a time with no free court. Never who. */
export interface CalendarWaiting extends WaitableTime {
  count: number;
}

export interface CalendarResponse {
  date: string;
  entries: CalendarEntry[];
  waiting: CalendarWaiting[];
}

export const joinWaitlistSchema = z.object({
  clubId: z.string().max(36),
  date: z.iso.date(),
  start: startMinute,
  duration: z.literal(DURATIONS),
});
export type JoinWaitlistInput = z.output<typeof joinWaitlistSchema>;

export interface WaitlistEntry extends WaitableTime {
  id: string;
  clubId: string;
  clubName: string;
  date: string;
  /** The club's local time has the same `date` and `start`; this is when the player joined. */
  createdAt: string;
  /** A court was given back and the player was told. Nothing is held for them. */
  notified: boolean;
}
