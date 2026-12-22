import { z } from 'zod';
import type { BookingTime } from './bookings.ts';
import type { CANCELLED_BY } from './bookings.ts';
import type { ClubDetails, Court } from './clubs.ts';
import { COUNTIES, type County, type CourtType, type PreferredSide } from './constants.ts';
import type { MatchPayment } from './payments.ts';
import type { MatchResult, PlayerHistory } from './results.ts';
import { levelSchema, nameSchema } from './schemas.ts';

// ---- Players and friends

export interface PlayerSummary {
  id: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  level: number | null;
  preferredSide: PreferredSide | null;
}

export const RELATIONS = ['none', 'friend', 'request_sent', 'request_received'] as const;
export type Relation = (typeof RELATIONS)[number];

export interface PlayerCard extends PlayerSummary {
  relation: Relation;
}

export interface PlayerProfile extends PlayerCard {
  matchesPlayed: number;
  /** Matches both of you played in. */
  matchesTogether: number;
  isBlocked: boolean;
  /** The latest matches and level changes, as many as `PROFILE_MATCHES_SHOWN` says. */
  history: PlayerHistory;
}

export interface FriendsResponse {
  friends: PlayerCard[];
  received: PlayerCard[];
  sent: PlayerCard[];
  blocked: PlayerSummary[];
}

export const playerSearchSchema = z.object({ q: z.string().trim().min(2).max(80) });

export const REPORT_REASONS = ['abuse', 'spam', 'fake', 'no_show', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const reportSchema = z.object({
  reason: z.enum(REPORT_REASONS, 'required'),
  details: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z.string().trim().max(1000, 'text_too_long').nullable(),
  ),
});
export type ReportInput = z.infer<typeof reportSchema>;

export interface AdminReport {
  id: string;
  reason: ReportReason;
  details: string | null;
  createdAt: string;
  isClosed: boolean;
  reporter: { id: string; name: string; email: string };
  reported: { id: string; name: string; email: string; isSuspended: boolean; isDeleted: boolean };
  /** The last messages between the two, copied when the report was made. */
  messages: { isFromReported: boolean; body: string; createdAt: string }[];
}

// ---- Matches: a player's booking together with the people in it

/** Only `joined` takes up a spot. */
export const MATCH_PLAYER_STATUSES = ['joined', 'invited', 'requested', 'declined', 'removed'] as const;
export type MatchPlayerStatus = (typeof MATCH_PLAYER_STATUSES)[number];

export const VISIBILITIES = ['private', 'open'] as const;
export type Visibility = (typeof VISIBILITIES)[number];
export const JOIN_MODES = ['instant', 'request'] as const;
export type JoinMode = (typeof JOIN_MODES)[number];

export const MAX_OPEN_INVITES = 10;
export const matchCapacity = (type: CourtType) => (type === 'double' ? 4 : 2);

export interface MatchPlayer {
  /** Identifies the place in this match, also for guests. */
  id: string;
  status: MatchPlayerStatus;
  isOrganiser: boolean;
  /** Null for a guest without an account. */
  player: PlayerSummary | null;
  guestName: string | null;
  /** Paid their own part online. Only people in the match see this. */
  hasPaid: boolean;
}

export interface Match extends BookingTime {
  club: Pick<ClubDetails, 'id' | 'name' | 'address' | 'city' | 'phone' | 'timezone'>;
  court: Pick<Court, 'name' | 'type' | 'environment'>;
  freeCancelUntil: string;
  cancelledBy: (typeof CANCELLED_BY)[number] | null;
  cancelReason: string | null;
  capacity: number;
  freeSpots: number;
  /** Outsiders only see who joined; people in the match also see who was invited. */
  players: MatchPlayer[];
  visibility: Visibility;
  levelMin: number | null;
  levelMax: number | null;
  joinMode: JoinMode;
  payment: MatchPayment;
  /** While the organiser is still paying. */
  holdUntil: string | null;
  isOrganiser: boolean;
  myStatus: MatchPlayerStatus | null;
  /** Only for the organiser, when the link is on. */
  inviteToken: string | null;
  /** Only for people who joined. */
  conversationId: string | null;
  /** Only for people who joined. */
  result: MatchResult | null;
  /** I may enter the result now: it is over, nobody did yet, and the places are all taken. */
  canEnterResult: boolean;
  /** The result counts, nobody proposed a correction yet, and it is not too late. */
  canChangeResult: boolean;
}

export const matchInviteSchema = z.object({ userIds: z.array(z.string().max(36)).min(1).max(MAX_OPEN_INVITES) });
export const guestSchema = z.object({ name: nameSchema });

export const matchSettingsSchema = z
  .object({
    visibility: z.enum(VISIBILITIES),
    joinMode: z.enum(JOIN_MODES),
    levelMin: levelSchema.nullable(),
    levelMax: levelSchema.nullable(),
  })
  .refine((value) => value.levelMin === null || value.levelMax === null || value.levelMin <= value.levelMax, {
    path: ['levelMax'],
    message: 'level_order',
  });
export type MatchSettingsInput = z.infer<typeof matchSettingsSchema>;

export const openMatchesSchema = z.object({
  county: z.enum(Object.keys(COUNTIES) as [County, ...County[]]).optional(),
  date: z.iso.date().optional(),
  /** Also show matches for other levels than mine. */
  anyLevel: z.enum(['true', 'false']).default('false'),
  page: z.coerce.number().int().min(1).max(500).default(1),
});
export type OpenMatchesInput = z.input<typeof openMatchesSchema>;

export interface OpenMatchesResponse {
  matches: Match[];
  hasMore: boolean;
}

/** What an invite link shows to anyone who opens it, also without an account. */
export interface InvitePreview extends BookingTime {
  clubName: string;
  clubCity: string;
  courtType: CourtType;
  organiserName: string;
  playerNames: string[];
  freeSpots: number;
}

// ---- Messages

export const MESSAGE_MAX_LENGTH = 2000;
export const messageSchema = z.object({
  body: z.string('required').trim().min(1, 'required').max(MESSAGE_MAX_LENGTH, 'text_too_long'),
});

/** Things a match room reports by itself. */
export const ROOM_EVENTS = ['joined', 'left', 'removed', 'cancelled'] as const;
export type RoomEvent = (typeof ROOM_EVENTS)[number];

export interface ChatMessage {
  id: string;
  conversationId: string;
  /** Who wrote it, or whom the event is about. */
  sender: Pick<PlayerSummary, 'id' | 'firstName' | 'lastName' | 'avatarUrl'> | null;
  event: RoomEvent | null;
  body: string;
  /** Taken away by its sender, who deleted their account: the body is empty. */
  isDeleted: boolean;
  createdAt: string;
}

export interface Conversation {
  id: string;
  type: 'direct' | 'match';
  /** The other person in a direct conversation. */
  other: PlayerSummary | null;
  match: (Pick<BookingTime, 'id' | 'date' | 'start' | 'duration' | 'status'> & { clubName: string }) | null;
  /** A first message from a stranger: "received" waits for my answer, "sent" for theirs. */
  request: 'received' | 'sent' | null;
  isBlocked: boolean;
  lastMessage: ChatMessage | null;
  unread: number;
}

export interface MessagesResponse {
  /** Oldest first. */
  messages: ChatMessage[];
  hasMore: boolean;
}

/** What happens when I write to someone I have no conversation with. */
export interface ContactResponse {
  player: PlayerSummary;
  conversationId: string | null;
  mode: 'open' | 'request' | 'blocked';
}

// ---- Notifications

export const NOTIFICATION_TYPES = [
  'match_invite',
  'match_joined',
  'match_left',
  'match_declined',
  'match_request',
  'match_accepted',
  'match_rejected',
  'match_removed',
  'match_cancelled',
  'friend_request',
  'friend_accepted',
  'payment_reminder',
  'payment_charged',
  'payment_failed',
  'payment_refunded',
  'payment_refund_failed',
  'invoice_issued',
  'payment_late',
  'waitlist_free',
  'result_submitted',
  'result_confirmed',
  'result_rejected',
  'result_change_submitted',
  'result_change_confirmed',
  'result_change_rejected',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface NotificationData {
  actor?: { id: string; name: string };
  match?: { id: string; clubName: string; date: string; start: number };
  /** A time at a club that a player was waiting for. */
  waitlist?: { clubId: string; clubName: string; date: string; start: number; duration: number };
  /** In bani. */
  amount?: number;
}

export interface AppNotification extends NotificationData {
  id: string;
  type: NotificationType;
  isRead: boolean;
  createdAt: string;
}

export interface InboxSummary {
  notifications: number;
  /** Conversations with something new. */
  messages: number;
  /** A match with an unpaid amount. New bookings wait until it is paid. */
  overdueBookingId: string | null;
}

/** Sent to the browser over the live connection. */
export interface ServerEvents {
  message: (message: ChatMessage) => void;
  /** A conversation was read on another device, accepted, or can no longer be used. */
  conversation: (conversationId: string) => void;
  notification: (notification: AppNotification) => void;
  /** Something about a match changed; load it again. */
  match: (bookingId: string) => void;
  friends: () => void;
}
