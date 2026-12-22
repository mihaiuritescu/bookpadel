import { z } from 'zod';
import {
  AMENITIES,
  BOOKING_WINDOW_DAYS,
  CANCELLATION_HOURS,
  COUNTIES,
  COURT_ENVIRONMENTS,
  COURT_TYPES,
  DAY_MINUTES,
  DURATIONS,
  MAX_PRICE_LEI,
  SLOT_MINUTES,
  type Amenity,
  type ClubStatus,
  type County,
  type Duration,
} from './constants.ts';
import { findHoursClash, findPriceClash, priceGaps, type OpeningInterval, type PriceRule } from './schedule.ts';

const text = (max: number) => z.string('required').trim().min(1, 'required').max(max, 'text_too_long');
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? null : value), schema.nullable());
const unique = <T>(values: T[]) => new Set(values).size === values.length;

/** Adds the missing https:// and accepts web addresses only, never other kinds of links. */
const websiteSchema = z
  .string()
  .trim()
  .max(200, 'text_too_long')
  .transform((value) => (/^https?:\/\//i.test(value) ? value : `https://${value}`))
  .pipe(z.url({ protocol: /^https?$/, hostname: z.regexes.domain, error: 'website_invalid' }));

export const clubProfileSchema = z.object({
  name: text(80),
  description: optional(z.string().trim().max(2000, 'text_too_long')),
  county: z.enum(Object.keys(COUNTIES) as [County, ...County[]], 'required'),
  city: text(80),
  address: text(200),
  phone: z
    .string('required')
    .trim()
    .min(1, 'required')
    .regex(/^\+?[\d ().-]{6,20}$/, 'phone_invalid'),
  website: optional(websiteSchema),
  amenities: z.array(z.enum(AMENITIES)).max(AMENITIES.length).refine(unique, 'invalid'),
});
export type ClubProfileInput = z.infer<typeof clubProfileSchema>;

/** Romania lies between these, which keeps a pin dragged out to sea or abroad from being saved. */
export const ROMANIA_BOUNDS = { south: 43.5, north: 48.3, west: 20.2, east: 29.8 } as const;

/** A pin on the map, or `null` to take it off. */
export const clubLocationSchema = z.object({
  location: z
    .object({
      lat: z.number('required').min(ROMANIA_BOUNDS.south, 'location_invalid').max(ROMANIA_BOUNDS.north, 'location_invalid'),
      lng: z.number('required').min(ROMANIA_BOUNDS.west, 'location_invalid').max(ROMANIA_BOUNDS.east, 'location_invalid'),
    })
    .nullable(),
});
export type ClubLocationInput = z.infer<typeof clubLocationSchema>;

export const courtSchema = z.object({
  name: text(40),
  type: z.enum(COURT_TYPES),
  environment: z.enum(COURT_ENVIRONMENTS),
  isActive: z.boolean(),
});
export type CourtInput = z.infer<typeof courtSchema>;

const time = z.number().int().min(0).max(DAY_MINUTES).multipleOf(SLOT_MINUTES);
const weekday = z.number().int().min(1).max(7);
const startsBeforeEnd = (range: { start: number; end: number }) => range.start < range.end;

/** Reports the row that clashes, so the form can point at it. */
const noClash =
  <T>(find: (items: readonly T[]) => number) =>
  (context: z.core.ParsePayload<T[]>) => {
    const index = find(context.value);
    if (index >= 0) {
      context.issues.push({ code: 'custom', message: 'time_overlap', input: context.value, path: [index] });
    }
  };

export const openingHoursSchema = z.object({
  hours: z
    .array(z.object({ weekday, start: time, end: time }).refine(startsBeforeEnd, 'time_order'))
    .max(7 * 6)
    .check(noClash<OpeningInterval>(findHoursClash)),
});

export const pricesSchema = z.object({
  rules: z
    .array(
      z
        .object({
          courtId: z.string().max(36).nullable(),
          weekdays: z.array(weekday).min(1, 'weekdays_required').max(7).refine(unique, 'invalid'),
          start: time,
          end: time,
          // Whole lei, so that half an hour is always a whole number of bani.
          pricePerHour: z
            .number('price_invalid')
            .min(100, 'price_invalid')
            .max(MAX_PRICE_LEI * 100, 'price_invalid')
            .multipleOf(100, 'price_invalid'),
        })
        .refine(startsBeforeEnd, 'time_order'),
    )
    .max(200)
    .check(noClash<PriceRule>(findPriceClash)),
});

export const bookingRulesSchema = z.object({
  durations: z.array(z.literal(DURATIONS)).min(1, 'duration_required').refine(unique, 'invalid'),
  cancellationHours: z.literal(CANCELLATION_HOURS),
  bookingWindowDays: z.literal(BOOKING_WINDOW_DAYS),
});
export type BookingRulesInput = z.infer<typeof bookingRulesSchema>;

export const closureSchema = z
  .object({
    startDate: z.iso.date('required'),
    endDate: z.iso.date('required'),
    reason: optional(z.string().trim().max(100, 'text_too_long')),
  })
  .refine((closure) => closure.startDate <= closure.endDate, { path: ['endDate'], message: 'date_order' });
export type ClosureInput = z.infer<typeof closureSchema>;

export const CLUB_DECISIONS = ['approve', 'reject', 'suspend'] as const;
export const clubDecisionSchema = z
  .object({
    decision: z.enum(CLUB_DECISIONS),
    note: optional(z.string().trim().max(500, 'text_too_long')),
  })
  .refine(({ decision, note }) => decision === 'approve' || note !== null, { path: ['note'], message: 'required' });
export type ClubDecisionInput = z.infer<typeof clubDecisionSchema>;

export interface Court extends CourtInput {
  id: string;
}

export interface Closure extends ClosureInput {
  id: string;
}

export interface ClubDetails {
  id: string;
  status: ClubStatus;
  /** Why the club was rejected or suspended. */
  statusNote: string | null;
  name: string;
  description: string | null;
  county: County;
  city: string;
  address: string;
  /** `null` until the club places its pin. */
  location: { lat: number; lng: number } | null;
  phone: string;
  website: string | null;
  amenities: Amenity[];
  durations: Duration[];
  cancellationHours: number;
  bookingWindowDays: number;
  timezone: string;
  /** The first photo is the cover. */
  photos: { id: string; url: string }[];
  courts: Court[];
  hours: OpeningInterval[];
  priceRules: PriceRule[];
  closures: Closure[];
}

export interface ClubResponse {
  /** `null` until the owner creates it. */
  club: ClubDetails | null;
}

export interface AdminClubSummary {
  id: string;
  name: string;
  city: string;
  county: County;
  status: ClubStatus;
  submittedAt: string | null;
}

export interface AdminClubResponse {
  club: ClubDetails;
  owner: { firstName: string; lastName: string; email: string };
}

export const SETUP_STEPS = ['courts', 'hours', 'prices'] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

/** What a club still needs before players could book. Empty means ready. */
export function missingSetup(club: Pick<ClubDetails, 'courts' | 'hours' | 'priceRules'>): SetupStep[] {
  const active = club.courts.filter((court) => court.isActive);
  const pricesComplete =
    club.hours.length > 0 &&
    (active.length > 0 ? active.map((court) => court.id) : [null]).every(
      (courtId) => priceGaps(club.hours, club.priceRules, courtId).length === 0,
    );
  const done: Record<SetupStep, boolean> = {
    courts: active.length > 0,
    hours: club.hours.length > 0,
    prices: pricesComplete,
  };
  return SETUP_STEPS.filter((step) => !done[step]);
}
