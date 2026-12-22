import {
  ACCOUNT_TYPES,
  BOOKING_KINDS,
  BOOKING_STATUSES,
  CANCELLED_BY,
  CLUB_STATUSES,
  COURT_ENVIRONMENTS,
  COURT_TYPES,
  DEFAULT_TIMEZONE,
  INVOICE_KINDS,
  JOIN_MODES,
  LOCALES,
  MATCH_PLAYER_STATUSES,
  MESSAGE_MAX_LENGTH,
  NOTIFICATION_TYPES,
  PAYMENT_KINDS,
  PAYMENT_MODES,
  PAYMENT_STATES,
  PAYMENT_STATUSES,
  PREFERRED_SIDES,
  RESULT_FORMATS,
  RESULT_STATUSES,
  REFUND_STATUSES,
  REPORT_REASONS,
  ROOM_EVENTS,
  USER_ROLES,
  VISIBILITIES,
  type AdminReport,
  type Amenity,
  type BillingCompany,
  type BillingPerson,
  type County,
  type Duration,
  type InvoiceBuyer,
  type NotificationData,
  type ResultChangeRecord,
  type SetScore,
} from '@bookpadel/shared';
import {
  type AnyMySqlColumn,
  boolean,
  date as calendarDate,
  datetime,
  decimal,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  smallint,
  tinyint,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { uuidv7 } from 'uuidv7';

const id = () => varchar('id', { length: 36 }).primaryKey().$defaultFn(uuidv7);
// All dates are stored in UTC.
const date = (name: string) => datetime(name, { mode: 'date', fsp: 3 });
const createdAt = () => date('created_at').notNull().$defaultFn(() => new Date());
const updatedAt = () => date('updated_at').notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date());

/** Every account belongs to a proven address: it is created from an emailed link. */
export const users = mysqlTable('users', {
  id: id(),
  email: varchar('email', { length: 254 }).notNull().unique(),
  /** Empty for an account made with Google: it has no password until one is set from "forgot password". */
  passwordHash: varchar('password_hash', { length: 255 }),
  role: mysqlEnum('role', USER_ROLES).notNull(),
  /** `deleted`: only the id is left, so that matches, chats and payments of others stay whole. Never active again. */
  status: mysqlEnum('status', ['active', 'suspended', 'deleted']).notNull().default('active'),
  firstName: varchar('first_name', { length: 60 }).notNull(),
  lastName: varchar('last_name', { length: 60 }).notNull(),
  avatarFile: varchar('avatar_file', { length: 100 }),
  locale: mysqlEnum('locale', LOCALES).notNull(),
  /** Sessions remember this number. Raising it logs the user out everywhere. */
  sessionEpoch: int('session_epoch').notNull().default(0),
  /** Last login or visit, to the day. Accounts nobody has used for 3 years are deleted. */
  lastActiveAt: date('last_active_at').notNull().$defaultFn(() => new Date()),
  /** When the email came that says the account will be deleted. Cleared by any visit. */
  inactivityWarnedAt: date('inactivity_warned_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [index('users_last_active_idx').on(table.status, table.role, table.lastActiveAt)]);

export const playerProfiles = mysqlTable('player_profiles', {
  userId: varchar('user_id', { length: 36 })
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  /** The level now: what the player declared, then what their competitive matches made of it. */
  level: decimal('level', { precision: 3, scale: 2, mode: 'number' }),
  /** What the player declared, where the level starts. Cannot be changed once a match counted for it. */
  startLevel: decimal('start_level', { precision: 2, scale: 1, mode: 'number' }),
  /** How sure the app is of the level, 0 to 1: the less sure, the more a match moves it. */
  levelReliability: decimal('level_reliability', { precision: 3, scale: 2, mode: 'number' }).notNull().default(0),
  preferredSide: mysqlEnum('preferred_side', PREFERRED_SIDES),
  isSearchable: boolean('is_searchable').notNull().default(true),
  updatedAt: updatedAt(),
});

/** People who filled in the registration form but have not opened the emailed link yet. */
export const pendingRegistrations = mysqlTable(
  'pending_registrations',
  {
    id: id(),
    tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
    email: varchar('email', { length: 254 }).notNull(),
    role: mysqlEnum('role', ACCOUNT_TYPES).notNull(),
    firstName: varchar('first_name', { length: 60 }).notNull(),
    lastName: varchar('last_name', { length: 60 }).notNull(),
    locale: mysqlEnum('locale', LOCALES).notNull(),
    expiresAt: date('expires_at').notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index('pending_registrations_email_idx').on(table.email),
    index('pending_registrations_expires_idx').on(table.expiresAt),
  ],
);

/** What is still to be done for a deleted account, and afterwards the proof that it was. No personal data. */
export const accountDeletions = mysqlTable(
  'account_deletions',
  {
    userId: varchar('user_id', { length: 36 })
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    deletedAt: date('deleted_at').notNull().$defaultFn(() => new Date()),
    /** They also took their messages away from the others. */
    hidesMessages: boolean('hides_messages').notNull(),
    /** Bookings are cancelled, matches left, and nothing written meanwhile is left. */
    erasedAt: date('erased_at'),
    /** The saved cards are gone from the provider too. */
    completedAt: date('completed_at'),
    nextStepAt: date('next_step_at').notNull().$defaultFn(() => new Date()),
    attempts: int('attempts').notNull().default(0),
  },
  (table) => [index('account_deletions_due_idx').on(table.completedAt, table.nextStepAt)],
);

/**
 * Who a deleted player was, only for those who paid online: for settling their money and for
 * legal claims. Never shown in matches, chats or lists, and read only by `modules/deletion`.
 */
export const deletedIdentities = mysqlTable('deleted_identities', {
  userId: varchar('user_id', { length: 36 })
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  email: varchar('email', { length: 254 }).notNull(),
  firstName: varchar('first_name', { length: 60 }).notNull(),
  lastName: varchar('last_name', { length: 60 }).notNull(),
  locale: mysqlEnum('locale', LOCALES).notNull(),
});

/** Who deleted their account while suspended, as a keyed hash of the address. */
export const barredAddresses = mysqlTable('barred_addresses', {
  emailHash: varchar('email_hash', { length: 64 }).primaryKey(),
  reason: mysqlEnum('reason', REPORT_REASONS),
  since: date('since').notNull(),
  until: date('until_at').notNull(),
});

/** The account at another service that logs in to this one, such as Google. */
export const oauthIdentities = mysqlTable(
  'oauth_identities',
  {
    id: id(),
    userId: varchar('user_id', { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: mysqlEnum('provider', ['google']).notNull(),
    /** The provider's own, never changing id of the person. The address can change; this cannot. */
    subject: varchar('subject', { length: 255 }).notNull(),
    /** The address the provider gave when the account was linked. */
    email: varchar('email', { length: 254 }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex('oauth_identities_subject_idx').on(table.provider, table.subject),
    index('oauth_identities_user_idx').on(table.userId),
  ],
);

/** Single-use links sent by email. Only a hash of the token is stored. */
export const authTokens = mysqlTable(
  'auth_tokens',
  {
    id: id(),
    userId: varchar('user_id', { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** `data_request`: for a suspended player, who cannot log in. */
    type: mysqlEnum('type', ['reset_password', 'data_request']).notNull(),
    tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
    expiresAt: date('expires_at').notNull(),
    createdAt: createdAt(),
  },
  (table) => [index('auth_tokens_user_type_idx').on(table.userId, table.type)],
);

const clubId = () =>
  varchar('club_id', { length: 36 })
    .notNull()
    .references(() => clubs.id, { onDelete: 'cascade' });

export const clubs = mysqlTable(
  'clubs',
  {
    id: id(),
    /** One club per account for now. */
    ownerId: varchar('owner_id', { length: 36 })
      .notNull()
      .unique()
      .references(() => users.id),
    status: mysqlEnum('status', CLUB_STATUSES).notNull().default('draft'),
    statusNote: varchar('status_note', { length: 500 }),
    submittedAt: date('submitted_at'),
    name: varchar('name', { length: 80 }).notNull(),
    description: varchar('description', { length: 2000 }),
    county: varchar('county', { length: 2 }).notNull().$type<County>(),
    city: varchar('city', { length: 80 }).notNull(),
    address: varchar('address', { length: 200 }).notNull(),
    /** Where the club is on the map; both are set, or neither. */
    lat: decimal('lat', { precision: 8, scale: 6, mode: 'number' }),
    lng: decimal('lng', { precision: 9, scale: 6, mode: 'number' }),
    phone: varchar('phone', { length: 21 }).notNull(),
    website: varchar('website', { length: 255 }),
    /** Opening hours, prices and closures are in this time zone. */
    timezone: varchar('timezone', { length: 40 }).notNull().default(DEFAULT_TIMEZONE),
    amenities: json('amenities').notNull().$type<Amenity[]>(),
    durations: json('durations').notNull().$type<Duration[]>(),
    cancellationHours: smallint('cancellation_hours').notNull().default(24),
    bookingWindowDays: smallint('booking_window_days').notNull().default(14),
    payAtClub: boolean('pay_at_club').notNull().default(true),
    /** `acct_…` at Stripe, `sim_…` for pretend payments. */
    paymentAccount: varchar('payment_account', { length: 64 }).unique(),
    canCharge: boolean('can_charge').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index('clubs_status_idx').on(table.status)],
);

export const clubPhotos = mysqlTable('club_photos', {
  id: id(),
  clubId: clubId(),
  file: varchar('file', { length: 100 }).notNull(),
  position: int('position').notNull(),
});

export const courts = mysqlTable(
  'courts',
  {
    id: id(),
    clubId: clubId(),
    name: varchar('name', { length: 40 }).notNull(),
    type: mysqlEnum('type', COURT_TYPES).notNull(),
    environment: mysqlEnum('environment', COURT_ENVIRONMENTS).notNull(),
    isActive: boolean('is_active').notNull().default(true),
    /**
     * Empty while the court exists. A deleted court that was ever booked is kept
     * for the history; its own id goes here, which frees the name.
     */
    archiveKey: varchar('archive_key', { length: 36 }).notNull().default(''),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex('courts_club_name_idx').on(table.clubId, table.name, table.archiveKey)],
);

/** Times are minutes after local midnight. */
export const openingHours = mysqlTable('opening_hours', {
  id: id(),
  clubId: clubId(),
  weekday: tinyint('weekday').notNull(),
  start: smallint('start_minute').notNull(),
  end: smallint('end_minute').notNull(),
});

export const priceRules = mysqlTable('price_rules', {
  id: id(),
  clubId: clubId(),
  /** Null: every court without a price of its own at that time. */
  courtId: varchar('court_id', { length: 36 }).references(() => courts.id, { onDelete: 'cascade' }),
  weekdays: json('weekdays').notNull().$type<number[]>(),
  start: smallint('start_minute').notNull(),
  end: smallint('end_minute').notNull(),
  /** In bani. */
  pricePerHour: int('price_per_hour').notNull(),
});

/** Whole days, both ends included, when the club is closed. */
export const closures = mysqlTable('closures', {
  id: id(),
  clubId: clubId(),
  startDate: calendarDate('start_date', { mode: 'string' }).notNull(),
  endDate: calendarDate('end_date', { mode: 'string' }).notNull(),
  reason: varchar('reason', { length: 100 }),
});

export const bookings = mysqlTable(
  'bookings',
  {
    id: id(),
    clubId: varchar('club_id', { length: 36 })
      .notNull()
      .references(() => clubs.id),
    courtId: varchar('court_id', { length: 36 })
      .notNull()
      .references(() => courts.id),
    kind: mysqlEnum('kind', BOOKING_KINDS).notNull(),
    status: mysqlEnum('status', BOOKING_STATUSES).notNull().default('confirmed'),
    startsAt: date('starts_at').notNull(),
    endsAt: date('ends_at').notNull(),
    /** In bani, frozen when the booking is made. */
    price: int('price'),
    /** The player who booked; empty for what the club adds itself. */
    organiserId: varchar('organiser_id', { length: 36 }).references(() => users.id),
    customerName: varchar('customer_name', { length: 120 }),
    customerPhone: varchar('customer_phone', { length: 30 }),
    note: varchar('note', { length: 200 }),
    /** Frozen too, so a club cannot change the rule for existing bookings. */
    freeCancelUntil: date('free_cancel_until'),
    cancelledAt: date('cancelled_at'),
    cancelledBy: mysqlEnum('cancelled_by', CANCELLED_BY),
    cancelReason: varchar('cancel_reason', { length: 300 }),
    paymentMode: mysqlEnum('payment_mode', PAYMENT_MODES).notNull().default('club'),
    paymentState: mysqlEnum('payment_state', PAYMENT_STATES),
    /** When the organiser's card pays for whoever has not. */
    paymentDueAt: date('payment_due_at'),
    remindedAt: date('reminded_at'),
    /** Only while the booking is pending. */
    holdUntil: date('hold_until'),
    /** The organiser's saved card at the club's Stripe account. Useless anywhere else. */
    customerId: varchar('customer_id', { length: 64 }),
    cardId: varchar('card_id', { length: 64 }),
    /** Whom to invite once it is paid: the players of this earlier match. */
    inviteFromId: varchar('invite_from_id', { length: 36 }),
    visibility: mysqlEnum('visibility', VISIBILITIES).notNull().default('private'),
    joinMode: mysqlEnum('join_mode', JOIN_MODES).notNull().default('instant'),
    levelMin: decimal('level_min', { precision: 2, scale: 1, mode: 'number' }),
    levelMax: decimal('level_max', { precision: 2, scale: 1, mode: 'number' }),
    /** The secret part of the invite link. Empty while the link is off. */
    inviteToken: varchar('invite_token', { length: 43 }).unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('bookings_club_time_idx').on(table.clubId, table.startsAt),
    index('bookings_organiser_time_idx').on(table.organiserId, table.endsAt),
    index('bookings_hold_idx').on(table.status, table.holdUntil),
    index('bookings_payment_due_idx').on(table.paymentState, table.paymentDueAt),
    index('bookings_visibility_time_idx').on(table.visibility, table.startsAt),
  ],
);

/**
 * One row for every half hour a court is taken. The primary key is what makes
 * double booking impossible, whatever the code above it does. Cancelling
 * deletes the rows.
 */
export const bookingSlots = mysqlTable(
  'booking_slots',
  {
    courtId: varchar('court_id', { length: 36 })
      .notNull()
      .references(() => courts.id),
    startsAt: date('starts_at').notNull(),
    bookingId: varchar('booking_id', { length: 36 })
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.courtId, table.startsAt] })],
);

const userRef = (name: string) => varchar(name, { length: 36 }).references(() => users.id, { onDelete: 'cascade' });
const bookingRef = () => varchar('booking_id', { length: 36 }).references(() => bookings.id, { onDelete: 'cascade' });

/** Everyone connected to a match. Only `joined` takes up a spot. */
export const bookingPlayers = mysqlTable(
  'booking_players',
  {
    id: id(),
    bookingId: bookingRef().notNull(),
    /** Empty for a guest without an account. */
    userId: userRef('user_id'),
    guestName: varchar('guest_name', { length: 60 }),
    status: mysqlEnum('status', MATCH_PLAYER_STATUSES).notNull(),
    /** The payment for this player's own part. */
    paymentId: varchar('payment_id', { length: 36 }).references((): AnyMySqlColumn => payments.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('booking_players_booking_user_idx').on(table.bookingId, table.userId),
    index('booking_players_user_status_idx').on(table.userId, table.status),
  ],
);

/**
 * What a match ended with. Entered by one player, it counts when one of the other team says it is
 * true, or when none says it is not for 24 hours. Only ids of people: names come from `users`, so
 * a deleted player's name is gone and the result stays for everyone else's statistics.
 */
export const matchResults = mysqlTable(
  'match_results',
  {
    id: id(),
    bookingId: bookingRef().notNull().unique(),
    status: mysqlEnum('status', RESULT_STATUSES).notNull(),
    format: mysqlEnum('format', RESULT_FORMATS).notNull(),
    sets: json('sets').notNull().$type<SetScore[]>(),
    winner: mysqlEnum('winner', ['a', 'b']).notNull(),
    setsA: tinyint('sets_a').notNull(),
    setsB: tinyint('sets_b').notNull(),
    isCompetitive: boolean('is_competitive').notNull(),
    submittedBy: userRef('submitted_by').notNull(),
    submittedAt: date('submitted_at').notNull(),
    /** Who said yes or no. Empty when nobody answered in time. */
    decidedBy: varchar('decided_by', { length: 36 }),
    decidedAt: date('decided_at'),
    /** Until it counts without an answer. */
    confirmsAt: date('confirms_at').notNull(),
    /** Its level changes have to be worked out again, from this match on. */
    ratingPending: boolean('rating_pending').notNull().default(false),
    /** A correction that waits for the other team. The result above counts until it is accepted. */
    change: json('change').$type<ResultChangeRecord>(),
    changedAt: date('changed_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('match_results_status_idx').on(table.status, table.confirmsAt),
    index('match_results_rating_idx').on(table.ratingPending),
  ],
);

/** One row per name, locked to make one piece of work run at a time, also on several servers. */
export const locks = mysqlTable('locks', { name: varchar('name', { length: 40 }).primaryKey() });

export const matchResultPlayers = mysqlTable(
  'match_result_players',
  {
    id: id(),
    resultId: varchar('result_id', { length: 36 })
      .notNull()
      .references(() => matchResults.id, { onDelete: 'cascade' }),
    /** The place in the match. */
    entryId: varchar('entry_id', { length: 36 })
      .notNull()
      .references(() => bookingPlayers.id),
    /** Empty for a guest. Kept here so that statistics need no join to find a person. */
    userId: varchar('user_id', { length: 36 }).references(() => users.id),
    team: mysqlEnum('team', ['a', 'b']).notNull(),
    /** What this match did to the player's level. Only for confirmed competitive matches. */
    levelBefore: decimal('level_before', { precision: 3, scale: 2, mode: 'number' }),
    levelAfter: decimal('level_after', { precision: 3, scale: 2, mode: 'number' }),
    reliabilityBefore: decimal('reliability_before', { precision: 3, scale: 2, mode: 'number' }),
    reliabilityAfter: decimal('reliability_after', { precision: 3, scale: 2, mode: 'number' }),
  },
  (table) => [
    uniqueIndex('match_result_players_entry_idx').on(table.resultId, table.entryId),
    index('match_result_players_user_idx').on(table.userId, table.resultId),
  ],
);

/** One row per pair, whoever asked. `pair_key` is both ids in order, so it cannot exist twice. */
export const friendships = mysqlTable(
  'friendships',
  {
    pairKey: varchar('pair_key', { length: 73 }).primaryKey(),
    requesterId: userRef('requester_id').notNull(),
    addresseeId: userRef('addressee_id').notNull(),
    acceptedAt: date('accepted_at'),
    createdAt: createdAt(),
  },
  (table) => [
    index('friendships_requester_idx').on(table.requesterId),
    index('friendships_addressee_idx').on(table.addresseeId),
  ],
);

export const blocks = mysqlTable(
  'blocks',
  {
    blockerId: userRef('blocker_id').notNull(),
    blockedId: userRef('blocked_id').notNull(),
    createdAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.blockerId, table.blockedId] }), index('blocks_blocked_idx').on(table.blockedId)],
);

/** Clubs a player marked, to find them again quickly. */
export const favouriteClubs = mysqlTable(
  'favourite_clubs',
  {
    userId: userRef('user_id').notNull(),
    clubId: clubId(),
    createdAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.clubId] }), index('favourite_clubs_club_idx').on(table.clubId)],
);

/**
 * A player waiting for a time with no free court. Nothing is held for them: when a court is given
 * back they are told, and whoever books first has it. `notifiedAt` is cleared when the time is full
 * again, so a second cancellation tells them again.
 */
export const waitlistEntries = mysqlTable(
  'waitlist_entries',
  {
    id: id(),
    userId: userRef('user_id').notNull(),
    clubId: clubId(),
    startsAt: date('starts_at').notNull(),
    duration: smallint('duration').notNull(),
    notifiedAt: date('notified_at'),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex('waitlist_entries_unique_idx').on(table.userId, table.clubId, table.startsAt, table.duration),
    index('waitlist_entries_club_time_idx').on(table.clubId, table.startsAt),
    index('waitlist_entries_time_idx').on(table.startsAt),
  ],
);

export const reports = mysqlTable(
  'reports',
  {
    id: id(),
    reporterId: userRef('reporter_id').notNull(),
    reportedId: userRef('reported_id').notNull(),
    reason: mysqlEnum('reason', REPORT_REASONS).notNull(),
    details: varchar('details', { length: 1000 }),
    messages: json('messages').notNull().$type<AdminReport['messages']>(),
    closedAt: date('closed_at'),
    createdAt: createdAt(),
  },
  (table) => [index('reports_created_idx').on(table.createdAt)],
);

export const conversations = mysqlTable('conversations', {
  id: id(),
  type: mysqlEnum('type', ['direct', 'match']).notNull(),
  /** Exactly one room per match and one conversation per pair of people. */
  bookingId: bookingRef().unique(),
  pairKey: varchar('pair_key', { length: 73 }).unique(),
  /** `request`: a stranger's first message. `declined` looks the same to the person who sent it. */
  status: mysqlEnum('status', ['open', 'request', 'declined']).notNull().default('open'),
  requestedBy: userRef('requested_by'),
  lastMessageAt: date('last_message_at').notNull().$defaultFn(() => new Date()),
  createdAt: createdAt(),
});

const conversationRef = () =>
  varchar('conversation_id', { length: 36 })
    .notNull()
    .references(() => conversations.id, { onDelete: 'cascade' });

/** Who can read and write. For match rooms this follows the list of players. */
export const conversationMembers = mysqlTable(
  'conversation_members',
  {
    conversationId: conversationRef(),
    userId: userRef('user_id').notNull(),
    lastReadId: varchar('last_read_id', { length: 36 }).notNull().default(''),
  },
  (table) => [primaryKey({ columns: [table.conversationId, table.userId] }), index('conversation_members_user_idx').on(table.userId)],
);

/** Ids grow with time, so they also give the order. */
export const messages = mysqlTable(
  'messages',
  {
    id: id(),
    conversationId: conversationRef(),
    senderId: userRef('sender_id'),
    event: mysqlEnum('event', ROOM_EVENTS),
    body: varchar('body', { length: MESSAGE_MAX_LENGTH }).notNull(),
    /** Taken away from the others by its sender. The text stays a while, for reports. */
    hiddenAt: date('hidden_at'),
    createdAt: createdAt(),
  },
  (table) => [index('messages_conversation_idx').on(table.conversationId, table.id)],
);

export const notifications = mysqlTable(
  'notifications',
  {
    id: id(),
    userId: userRef('user_id').notNull(),
    type: mysqlEnum('type', NOTIFICATION_TYPES).notNull(),
    data: json('data').notNull().$type<NotificationData>(),
    readAt: date('read_at'),
    createdAt: createdAt(),
  },
  (table) => [index('notifications_user_idx').on(table.userId, table.id)],
);

/** What a player wants on their invoices. */
export const billingDetails = mysqlTable('billing_details', {
  userId: varchar('user_id', { length: 36 })
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  person: json('person').$type<BillingPerson>(),
  company: json('company').$type<BillingCompany>(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** When the club was last told about an invoice or a credit note, and when it was reminded of that. */
const clubEmails = () => ({
  invoiceAskedAt: date('invoice_asked_at'),
  invoiceRemindedAt: date('invoice_reminded_at'),
});

/**
 * Every attempt to take money. What is owed for a booking is always worked out
 * from these rows and `refunds`, never stored on its own.
 */
export const payments = mysqlTable(
  'payments',
  {
    id: id(),
    bookingId: varchar('booking_id', { length: 36 })
      .notNull()
      .references(() => bookings.id),
    payerId: varchar('payer_id', { length: 36 })
      .notNull()
      .references(() => users.id),
    /** The club's account at that time, where the money is. */
    account: varchar('account', { length: 64 }).notNull(),
    kind: mysqlEnum('kind', PAYMENT_KINDS).notNull(),
    status: mysqlEnum('status', PAYMENT_STATUSES).notNull().default('pending'),
    amount: int('amount').notNull(),
    sessionId: varchar('session_id', { length: 120 }).unique(),
    sessionUrl: varchar('session_url', { length: 2000 }),
    intentId: varchar('intent_id', { length: 64 }).unique(),
    paidAt: date('paid_at'),
    /** Only for saved cards: what the bank shows. Kept, because a repeated request must not differ in anything. */
    description: varchar('description', { length: 200 }),
    /** Only for saved cards: how often there was no final answer, and when to ask again. */
    attempts: int('attempts').notNull().default(0),
    nextAttemptAt: date('next_attempt_at'),
    /** Who the invoice is for. Empty when nobody asked for one. */
    buyer: json('buyer').$type<InvoiceBuyer>(),
    /** Who the club's last email said it is for. Empty before the first, and when that said it was taken back. */
    invoiceToldBuyer: json('invoice_told_buyer').$type<InvoiceBuyer>(),
    ...clubEmails(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index('payments_booking_idx').on(table.bookingId), index('payments_status_idx').on(table.status, table.createdAt)],
);

/** Money on its way back. The row comes first and is worked off until Stripe confirms. */
export const refunds = mysqlTable(
  'refunds',
  {
    id: id(),
    paymentId: varchar('payment_id', { length: 36 })
      .notNull()
      .references(() => payments.id),
    amount: int('amount').notNull(),
    status: mysqlEnum('status', REFUND_STATUSES).notNull().default('pending'),
    attempts: int('attempts').notNull().default(0),
    nextAttemptAt: date('next_attempt_at').notNull().$defaultFn(() => new Date()),
    /** For money that arrived after its payment was given up. The player hears that instead of "refunded". */
    isLate: boolean('is_late').notNull().default(false),
    /** Already taken off the invoice, so it needs no credit note. */
    isBeforeInvoice: boolean('is_before_invoice').notNull().default(false),
    /** Made by the club in its own Stripe dashboard. It lowers the price, so nobody pays for it later. */
    byClub: boolean('by_club').notNull().default(false),
    /** Stripe's id of a refund the club made: the same message about it can come twice. */
    providerRefundId: varchar('provider_refund_id', { length: 64 }).unique(),
    ...clubEmails(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index('refunds_payment_idx').on(table.paymentId), index('refunds_due_idx').on(table.status, table.nextAttemptAt)],
);

/**
 * Invoices and credit notes that clubs made in their own software. What is still
 * to be made is worked out from payments, refunds and these rows.
 */
export const invoiceDocuments = mysqlTable(
  'invoice_documents',
  {
    /** The refund of a credit note, otherwise the payment. There is at most one for each. */
    subjectId: varchar('subject_id', { length: 36 }).primaryKey(),
    paymentId: varchar('payment_id', { length: 36 })
      .notNull()
      .references(() => payments.id),
    kind: mysqlEnum('kind', INVOICE_KINDS).notNull(),
    amount: int('amount').notNull(),
    number: varchar('number', { length: 40 }).notNull(),
    file: varchar('file', { length: 100 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index('invoice_documents_payment_idx').on(table.paymentId)],
);
