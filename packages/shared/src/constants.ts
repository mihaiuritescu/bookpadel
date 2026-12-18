export const LOCALES = ['ro', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'ro';

export const USER_ROLES = ['player', 'club', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

/** Account types people can pick themselves. Admins are never self-registered. */
export const ACCOUNT_TYPES = ['player', 'club'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const PREFERRED_SIDES = ['left', 'right', 'both'] as const;
export type PreferredSide = (typeof PREFERRED_SIDES)[number];

export const LEVEL_MIN = 1;
export const LEVEL_MAX = 7;
export const LEVEL_STEP = 0.5;

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
/** Larger photos are refused: decoding them takes too much memory. */
export const IMAGE_MAX_PIXELS = 80_000_000;
/** Avatars are saved as a square of this side. */
export const AVATAR_SIZE = 400;
/** Club photos are saved to fit inside this box, never enlarged. */
export const CLUB_PHOTO_BOX = { width: 1600, height: 1200 } as const;

export const CLUB_STATUSES = ['draft', 'pending', 'approved', 'rejected', 'suspended'] as const;
export type ClubStatus = (typeof CLUB_STATUSES)[number];

export const COURT_TYPES = ['double', 'single'] as const;
export type CourtType = (typeof COURT_TYPES)[number];

export const COURT_ENVIRONMENTS = ['indoor', 'covered', 'outdoor'] as const;
export type CourtEnvironment = (typeof COURT_ENVIRONMENTS)[number];

export const AMENITIES = [
  'parking',
  'changing_rooms',
  'showers',
  'lockers',
  'racket_rental',
  'shop',
  'cafe',
  'wifi',
  'coaching',
  'accessible',
] as const;
export type Amenity = (typeof AMENITIES)[number];

/** Booking lengths in minutes. */
export const DURATIONS = [60, 90, 120] as const;
export type Duration = (typeof DURATIONS)[number];

/** Hours before the match until which cancelling is free. */
export const CANCELLATION_HOURS = [0, 2, 4, 6, 12, 24, 48, 72] as const;

/** How many days ahead a club can let players book. */
export const BOOKING_WINDOW_DAYS = [7, 14, 21, 30, 60, 90] as const;
/** Keeps one account from filling a club's calendar. */
export const MAX_UPCOMING_BOOKINGS = 10;
/** Keeps one account from asking about every time of the club, and a list from becoming a stampede. */
export const WAITLIST_MAX_PER_PLAYER = 10;
export const WAITLIST_MAX_PER_LIST = 25;

export const DEFAULT_TIMEZONE = 'Europe/Bucharest';

/** Everything on the calendar happens in steps of this many minutes. */
export const SLOT_MINUTES = 30;
export const DAY_MINUTES = 24 * 60;
/** ISO weekdays: Monday is 1, Sunday is 7. */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

export const MAX_PHOTOS = 8;
export const MAX_COURTS = 50;
export const MAX_CLOSURES = 100;
export const MAX_PRICE_LEI = 2000;

export const COUNTIES = {
  AB: 'Alba', AR: 'Arad', AG: 'Argeș', BC: 'Bacău', BH: 'Bihor', BN: 'Bistrița-Năsăud', BT: 'Botoșani',
  BR: 'Brăila', BV: 'Brașov', B: 'București', BZ: 'Buzău', CL: 'Călărași', CS: 'Caraș-Severin', CJ: 'Cluj',
  CT: 'Constanța', CV: 'Covasna', DB: 'Dâmbovița', DJ: 'Dolj', GL: 'Galați', GR: 'Giurgiu', GJ: 'Gorj',
  HR: 'Harghita', HD: 'Hunedoara', IL: 'Ialomița', IS: 'Iași', IF: 'Ilfov', MM: 'Maramureș', MH: 'Mehedinți',
  MS: 'Mureș', NT: 'Neamț', OT: 'Olt', PH: 'Prahova', SJ: 'Sălaj', SM: 'Satu Mare', SB: 'Sibiu', SV: 'Suceava',
  TR: 'Teleorman', TM: 'Timiș', TL: 'Tulcea', VL: 'Vâlcea', VS: 'Vaslui', VN: 'Vrancea',
} as const;
export type County = keyof typeof COUNTIES;
