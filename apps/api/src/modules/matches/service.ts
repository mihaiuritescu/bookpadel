import {
  MAX_OPEN_INVITES,
  matchCapacity,
  toMoment,
  DEFAULT_TIMEZONE,
  type InvitePreview,
  type Match,
  type MatchSettingsInput,
  type NotificationData,
  type NotificationType,
  type OpenMatchesResponse,
  type openMatchesSchema,
} from '@bookpadel/shared';
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, ne, notExists, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import type { z } from 'zod';
import type { Config } from '../../config.ts';
import { transactionWithRetry, type Db, type Transaction } from '../../db/client.ts';
import { bookingPlayers, bookings, clubs, conversationMembers, conversations, courts, playerProfiles, users } from '../../db/schema.ts';
import { AppError, notFound } from '../../errors.ts';
import type { BackgroundTasks } from '../../lib/background.ts';
import { matchAcceptedMail, matchInviteMail } from '../../lib/booking-emails.ts';
import type { Mailer } from '../../lib/mailer.ts';
import type { Realtime } from '../../lib/realtime.ts';
import { randomToken } from '../../lib/secrets.ts';
import type { UserRow } from '../../plugins/session.ts';
import { loadMailData } from '../bookings/mail-data.ts';
import { bookingTime, type BookingRow } from '../bookings/time.ts';
import { enterRoom, leaveRoom, type ChatService } from '../chat/service.ts';
import type { PaymentService } from '../payments/service.ts';
import type { NotificationService } from '../notifications/service.ts';
import { blockedWith, findPlayers, findPlayersFor, fullName, isBlockedWithAny } from '../social/players.ts';
import { loadMatches } from './load.ts';

type EntryRow = typeof bookingPlayers.$inferSelect;

/** A match locked for a change: nobody else can join or leave until we are done. */
interface LockedMatch {
  booking: BookingRow;
  capacity: number;
  entries: EntryRow[];
}

const PAGE = 20;
const LOADED_AT_ONCE = 100;

/** One answer for everyone who cannot be in the match, so that it tells nobody about a block. */
const playerUnavailable = () => new AppError(403, 'player_unavailable');

/** The chat of a match, from the moment the court is booked. Runs inside that transaction. */
export async function openRoom(tx: Transaction, bookingId: string, organiserId: string): Promise<void> {
  const [room] = await tx.insert(conversations).values({ type: 'match', bookingId }).$returningId();
  await tx.insert(conversationMembers).values({ conversationId: room!.id, userId: organiserId });
}

export class MatchService {
  constructor(
    private readonly db: Db,
    private readonly mailer: Mailer,
    private readonly config: Config,
    private readonly background: BackgroundTasks,
    private readonly realtime: Realtime,
    private readonly notifications: NotificationService,
    private readonly chat: ChatService,
    private readonly payments: PaymentService,
  ) {}

  async list(userId: string, scope: 'upcoming' | 'pending' | 'past'): Promise<Match[]> {
    const now = new Date();
    const isPast = scope === 'past';
    const canComeIn = scope === 'pending' ? this.withoutBlocked(await blockedWith(this.db, userId)) : undefined;
    const upcoming = and(gt(bookings.endsAt, now), eq(bookings.status, 'confirmed'));
    const rows = await this.db
      .select({ id: bookings.id })
      .from(bookingPlayers)
      .innerJoin(bookings, eq(bookings.id, bookingPlayers.bookingId))
      .where(
        and(
          eq(bookingPlayers.userId, userId),
          scope === 'pending'
            ? and(inArray(bookingPlayers.status, ['invited', 'requested']), upcoming, gt(bookings.startsAt, now), canComeIn)
            : eq(bookingPlayers.status, 'joined'),
          isPast
            ? or(and(lte(bookings.endsAt, now), eq(bookings.status, 'confirmed')), eq(bookings.status, 'cancelled'))
            : upcoming,
        ),
      )
      .orderBy(isPast ? desc(bookings.startsAt) : asc(bookings.startsAt))
      .limit(100);
    return loadMatches(this.db, this.payments, userId, rows.map((row) => row.id));
  }

  /** What the three lists show together, however many there are. */
  async listAll(userId: string): Promise<Match[]> {
    const stillOpen = this.withoutBlocked(await blockedWith(this.db, userId));
    const now = new Date();
    const rows = await this.db
      .select({ id: bookings.id })
      .from(bookingPlayers)
      .innerJoin(bookings, eq(bookings.id, bookingPlayers.bookingId))
      .where(
        and(
          eq(bookingPlayers.userId, userId),
          or(
            eq(bookingPlayers.status, 'joined'),
            and(
              inArray(bookingPlayers.status, ['invited', 'requested']),
              eq(bookings.status, 'confirmed'),
              gt(bookings.startsAt, now),
              stillOpen,
            ),
          ),
        ),
      )
      .orderBy(asc(bookings.startsAt), asc(bookings.id));
    const all: Match[] = [];
    for (let from = 0; from < rows.length; from += LOADED_AT_ONCE) {
      const ids = rows.slice(from, from + LOADED_AT_ONCE).map((row) => row.id);
      all.push(...(await loadMatches(this.db, this.payments, userId, ids)));
    }
    return all;
  }

  /**
   * People in the match always see it. Those who were asked or asked themselves, and everyone while
   * it is open, see it unless they and someone in it blocked each other.
   */
  async get(userId: string, bookingId: string): Promise<Match> {
    const [match] = await loadMatches(this.db, this.payments, userId, [bookingId]);
    if (!match) throw notFound();
    if (match.myStatus === 'joined') return match;
    const isAsked = match.myStatus === 'invited' || match.myStatus === 'requested';
    if (!isAsked && !isOpen(match)) throw notFound();
    const inside = match.players.flatMap((entry) => (entry.status === 'joined' && entry.player ? entry.player.id : []));
    if (await isBlockedWithAny(this.db, userId, inside)) throw notFound();
    return match;
  }

  async searchOpen(user: UserRow, input: z.output<typeof openMatchesSchema>): Promise<OpenMatchesResponse> {
    const [profile] = await this.db.select().from(playerProfiles).where(eq(playerProfiles.userId, user.id));
    const blocked = await blockedWith(this.db, user.id);
    // Both look up one booking at a time through the (booking_id, user_id) index, so the
    // search costs the same however many matches the user and everyone else have.
    const mine = alias(bookingPlayers, 'mine');
    const counted = alias(bookingPlayers, 'counted');
    const joined = this.db
      .select({ total: sql<number>`count(*)` })
      .from(counted)
      .where(and(eq(counted.bookingId, bookings.id), eq(counted.status, 'joined')));
    const level = profile?.level ?? null;
    const rows = await this.db
      .select({ id: bookings.id })
      .from(bookings)
      .innerJoin(clubs, eq(clubs.id, bookings.clubId))
      .innerJoin(courts, eq(courts.id, bookings.courtId))
      .innerJoin(users, eq(users.id, bookings.organiserId))
      .where(
        and(
          eq(bookings.visibility, 'open'),
          eq(bookings.status, 'confirmed'),
          gt(bookings.startsAt, new Date()),
          eq(users.status, 'active'),
          lt(sql`(${joined})`, sql`case ${courts.type} when 'double' then ${matchCapacity('double')} else ${matchCapacity('single')} end`),
          this.withoutBlocked(blocked),
          notExists(
            this.db
              .select({ id: mine.id })
              .from(mine)
              .where(and(eq(mine.bookingId, bookings.id), eq(mine.userId, user.id), ne(mine.status, 'declined'))),
          ),
          input.county ? eq(clubs.county, input.county) : undefined,
          input.date
            ? and(
                gte(bookings.startsAt, toMoment(input.date, 0, DEFAULT_TIMEZONE)!),
                lt(bookings.startsAt, toMoment(input.date, 24 * 60, DEFAULT_TIMEZONE)!),
              )
            : undefined,
          input.anyLevel === 'false' && level !== null
            ? and(
                or(isNull(bookings.levelMin), lte(bookings.levelMin, level)),
                or(isNull(bookings.levelMax), gte(bookings.levelMax, level)),
              )
            : undefined,
        ),
      )
      .orderBy(asc(bookings.startsAt), asc(bookings.id))
      .limit(PAGE + 1)
      .offset((input.page - 1) * PAGE);
    return {
      matches: await loadMatches(this.db, this.payments, user.id, rows.slice(0, PAGE).map((row) => row.id)),
      hasMore: rows.length > PAGE,
    };
  }

  async invite(user: UserRow, bookingId: string, userIds: string[]): Promise<Match> {
    const players = await findPlayersFor(this.db, user.id, userIds);
    const invited = await this.change(bookingId, async (tx, match) => {
      this.requireOrganiser(match, user.id);
      if (userIds.some((id) => !players.has(id))) throw playerUnavailable();
      const wanted = [...players.keys()].filter((id) => {
        const status = match.entries.find((entry) => entry.userId === id)?.status;
        return status !== 'joined' && status !== 'invited';
      });
      // Before the limit, where a suspended player is refused too.
      for (const id of wanted) await this.requireNoBlock(tx, match, id, playerUnavailable);
      const open = match.entries.filter((entry) => entry.status === 'invited').length;
      if (open + wanted.length > MAX_OPEN_INVITES) throw new AppError(409, 'too_many_invites');
      const result: { id: string; wasRequested: boolean }[] = [];
      for (const id of wanted) {
        // Again: someone earlier in the list can have come in.
        await this.requireNoBlock(tx, match, id, playerUnavailable);
        const wasRequested = match.entries.find((entry) => entry.userId === id)?.status === 'requested';
        // Inviting someone who already asked to join is a yes.
        if (wasRequested) await this.join(tx, match, id);
        else await this.setEntry(tx, match, id, 'invited');
        result.push({ id, wasRequested });
      }
      return result;
    });
    for (const { id, wasRequested } of invited) {
      if (wasRequested) this.afterJoin(bookingId, id, { accepted: true });
      else this.tell([id], 'match_invite', bookingId, user);
    }
    this.sendMail('invite', bookingId, invited.filter((item) => !item.wasRequested).map((item) => item.id));
    return this.changed(user.id, bookingId);
  }

  /** Invites the people of an earlier match again, quietly skipping anyone who cannot be. */
  async inviteAgain(user: UserRow, bookingId: string, earlierId: string): Promise<void> {
    const [earlier] = await loadMatches(this.db, this.payments, user.id, [earlierId]);
    if (earlier?.myStatus !== 'joined') return;
    const blocked = await blockedWith(this.db, user.id);
    const ids = earlier.players.flatMap((entry) => (entry.status === 'joined' && entry.player ? entry.player.id : []));
    const active = await findPlayers(this.db, ids.filter((id) => id !== user.id && !blocked.has(id)));
    if (active.size > 0) await this.invite(user, bookingId, [...active.keys()]);
  }

  async addGuest(user: UserRow, bookingId: string, name: string): Promise<Match> {
    await this.change(bookingId, async (tx, match) => {
      this.requireOrganiser(match, user.id);
      this.requireSpot(match);
      await tx.insert(bookingPlayers).values({ bookingId, guestName: name, status: 'joined' });
    });
    return this.changed(user.id, bookingId);
  }

  async updateSettings(user: UserRow, bookingId: string, settings: MatchSettingsInput): Promise<Match> {
    await this.change(bookingId, async (tx, match) => {
      this.requireOrganiser(match, user.id);
      await tx.update(bookings).set(settings).where(eq(bookings.id, bookingId));
    });
    return this.changed(user.id, bookingId);
  }

  /** Turning the link on again gives a new one, so an old link that leaked stops working. */
  async setInviteLink(user: UserRow, bookingId: string, on: boolean): Promise<Match> {
    await this.change(bookingId, async (tx, match) => {
      this.requireOrganiser(match, user.id);
      await tx.update(bookings).set({ inviteToken: on ? randomToken() : null }).where(eq(bookings.id, bookingId));
    });
    return this.get(user.id, bookingId);
  }

  async respond(user: UserRow, bookingId: string, accept: boolean): Promise<Match | null> {
    await this.change(bookingId, async (tx, match) => {
      const entry = match.entries.find((item) => item.userId === user.id);
      if (entry?.status !== 'invited') throw notFound();
      // Also for a no: one that was taken back cannot be declined either.
      await this.requireNoBlock(tx, match, user.id);
      if (accept) await this.join(tx, match, user.id);
      else await this.setEntry(tx, match, user.id, 'declined');
    });
    if (accept) {
      this.afterJoin(bookingId, user.id, { actor: user });
      return this.changed(user.id, bookingId);
    }
    await this.tellOrganiser('match_declined', bookingId, user);
    await this.broadcast(bookingId, [user.id]);
    return null;
  }

  /** Joins an open match, or asks to when the organiser wants to decide. */
  async joinOpen(user: UserRow, bookingId: string): Promise<Match> {
    const [visible] = await loadMatches(this.db, this.payments, user.id, [bookingId]);
    if (!visible || !isOpen(visible)) throw notFound();
    const [profile] = await this.db.select().from(playerProfiles).where(eq(playerProfiles.userId, user.id));
    const outcome = await this.change(bookingId, async (tx, match) => {
      const { booking } = match;
      if (booking.visibility !== 'open') throw notFound();
      const entry = match.entries.find((item) => item.userId === user.id);
      if (entry?.status === 'removed') throw notFound();
      if (entry?.status === 'joined') throw new AppError(409, 'already_in_match');
      // Before anything else could say that the match is there.
      await this.requireNoBlock(tx, match, user.id);
      if (entry?.status === 'requested') throw new AppError(409, 'already_in_match');
      if (entry?.status !== 'invited') {
        const level = profile?.level ?? null;
        if (booking.levelMin !== null || booking.levelMax !== null) {
          if (level === null) throw new AppError(409, 'level_required');
          const fits = level >= (booking.levelMin ?? level) && level <= (booking.levelMax ?? level);
          if (!fits) throw new AppError(409, 'level_mismatch');
        }
      }
      this.requireSpot(match);
      if (booking.joinMode === 'request' && entry?.status !== 'invited') {
        await this.setEntry(tx, match, user.id, 'requested');
        return 'requested';
      }
      await this.join(tx, match, user.id);
      return 'joined';
    });
    if (outcome === 'joined') this.afterJoin(bookingId, user.id, { actor: user });
    else await this.tellOrganiser('match_request', bookingId, user);
    return this.changed(user.id, bookingId);
  }

  /** Public, but for a player it is as if there were no link when they cannot join because of a block. */
  async previewLink(token: string, viewerId: string | undefined): Promise<InvitePreview> {
    const booking = await this.byToken(token);
    const [place] = await this.db
      .select({ club: clubs, court: courts, organiser: users })
      .from(bookings)
      .innerJoin(clubs, eq(clubs.id, bookings.clubId))
      .innerJoin(courts, eq(courts.id, bookings.courtId))
      .innerJoin(users, eq(users.id, bookings.organiserId))
      .where(eq(bookings.id, booking.id));
    const joined = await this.db
      .select({ entry: bookingPlayers, user: users })
      .from(bookingPlayers)
      .leftJoin(users, eq(users.id, bookingPlayers.userId))
      .where(and(eq(bookingPlayers.bookingId, booking.id), eq(bookingPlayers.status, 'joined')));
    if (viewerId) {
      const inside = joined.flatMap(({ entry }) => entry.userId ?? []);
      if (!inside.includes(viewerId) && (await isBlockedWithAny(this.db, viewerId, inside))) throw notFound();
    }
    const { club, court, organiser } = place!;
    return {
      ...bookingTime(booking, club.timezone),
      // Anyone with the link sees this, so it has first names only and not the match's own id.
      id: '',
      clubName: club.name,
      clubCity: club.city,
      courtType: court.type,
      organiserName: organiser.firstName,
      playerNames: joined.map(({ entry, user }) => user?.firstName ?? entry.guestName ?? ''),
      freeSpots: Math.max(0, matchCapacity(court.type) - joined.length),
    };
  }

  async joinByLink(user: UserRow, token: string): Promise<Match> {
    const { id } = await this.byToken(token);
    const joined = await this.change(id, async (tx, match) => {
      if (match.booking.inviteToken !== token) throw notFound();
      const status = match.entries.find((entry) => entry.userId === user.id)?.status;
      if (status === 'removed') throw notFound();
      if (status === 'joined') return false;
      await this.requireNoBlock(tx, match, user.id);
      await this.join(tx, match, user.id);
      return true;
    });
    if (joined) this.afterJoin(id, user.id, { actor: user });
    return this.changed(user.id, id);
  }

  async acceptRequest(user: UserRow, bookingId: string, entryId: string): Promise<Match> {
    const playerId = await this.change(bookingId, async (tx, match) => {
      this.requireOrganiser(match, user.id);
      const entry = match.entries.find((item) => item.id === entryId);
      if (entry?.status !== 'requested' || !entry.userId) throw notFound();
      if (!(await findPlayers(tx, [entry.userId])).has(entry.userId)) throw playerUnavailable();
      await this.requireNoBlock(tx, match, entry.userId, playerUnavailable);
      await this.join(tx, match, entry.userId);
      return entry.userId;
    });
    this.afterJoin(bookingId, playerId, { accepted: true });
    this.sendMail('accepted', bookingId, [playerId]);
    return this.changed(user.id, bookingId);
  }

  /** The organiser takes someone out: a player, a guest, an invitation or a request. */
  async remove(user: UserRow, bookingId: string, entryId: string): Promise<Match> {
    const { entry, wasHidden } = await this.change(bookingId, async (tx, match) => {
      this.requireOrganiser(match, user.id);
      const found = match.entries.find((item) => item.id === entryId);
      if (!found || found.status === 'removed' || found.userId === user.id) throw notFound();
      const isAsked = found.status === 'invited' || found.status === 'requested';
      const wasHidden = isAsked && (await isBlockedWithAny(tx, found.userId!, insideOf(match.entries)));
      await this.payments.playerLeaves(tx, match.booking, found, true);
      if (!found.userId || found.status === 'invited' || found.status === 'declined') {
        await tx.delete(bookingPlayers).where(eq(bookingPlayers.id, found.id));
      } else {
        await this.setEntry(tx, match, found.userId, 'removed');
        await leaveRoom(tx, bookingId, found.userId);
      }
      return { entry: found, wasHidden };
    });
    // For them it was already gone.
    const hears = entry.userId && !wasHidden ? [entry.userId] : [];
    if (entry.userId && entry.status === 'joined') {
      this.tell([entry.userId], 'match_removed', bookingId, user);
      this.background.run('room event', () => this.chat.report(bookingId, 'removed', entry.userId!));
    } else if (entry.status === 'requested') {
      this.tell(hears, 'match_rejected', bookingId, user);
    }
    this.payments.followUp(bookingId);
    await this.broadcast(bookingId, hears);
    return this.get(user.id, bookingId);
  }

  /** Also takes back a request to join. The organiser cannot leave, only cancel. */
  async leave(user: UserRow, bookingId: string, at = new Date()): Promise<void> {
    const status = await this.change(bookingId, async (tx, match) => {
      const entry = match.entries.find((item) => item.userId === user.id);
      const canLeave = entry?.status === 'joined' || entry?.status === 'requested';
      if (!entry || !canLeave || match.booking.organiserId === user.id) throw notFound();
      if (entry.status === 'requested') await this.requireNoBlock(tx, match, user.id);
      await this.payments.playerLeaves(tx, match.booking, entry, false, at);
      await tx.delete(bookingPlayers).where(eq(bookingPlayers.id, entry.id));
      await leaveRoom(tx, bookingId, user.id);
      return entry.status;
    });
    if (status === 'joined') {
      await this.tellOrganiser('match_left', bookingId, user);
      this.background.run('room event', () => this.chat.report(bookingId, 'left', user.id));
    }
    this.payments.followUp(bookingId);
    await this.broadcast(bookingId, [user.id]);
  }

  /** A deleted player's invitations, requests and refusals. Where they played, they stay. */
  async forget(userId: string): Promise<void> {
    const gone = await this.db
      .select({ id: bookingPlayers.id, bookingId: bookingPlayers.bookingId })
      .from(bookingPlayers)
      .where(and(eq(bookingPlayers.userId, userId), ne(bookingPlayers.status, 'joined')));
    for (const { id, bookingId } of gone) {
      await transactionWithRetry(this.db, async (tx) => {
        await tx.select({ id: bookings.id }).from(bookings).where(eq(bookings.id, bookingId)).for('update');
        await tx.delete(bookingPlayers).where(and(eq(bookingPlayers.id, id), ne(bookingPlayers.status, 'joined')));
      });
      await this.broadcast(bookingId, []);
    }
  }

  /** Everyone in the match hears about it, except the person who cancelled. */
  async cancelled(bookingId: string, by: UserRow | null): Promise<void> {
    const entries = await this.followers(bookingId);
    const told = entries.flatMap((entry) =>
      entry.userId && entry.userId !== by?.id && ['joined', 'invited', 'requested'].includes(entry.status) ? entry.userId : [],
    );
    this.tell(told, 'match_cancelled', bookingId, by);
    if (by) this.background.run('room event', () => this.chat.report(bookingId, 'cancelled', by.id));
    await this.broadcast(bookingId, []);
  }

  // ---- Inside a change

  private change<T>(bookingId: string, apply: (tx: Transaction, match: LockedMatch) => Promise<T>): Promise<T> {
    return transactionWithRetry(this.db, async (tx) => {
      const [booking] = await tx
        .select()
        .from(bookings)
        .where(and(eq(bookings.id, bookingId), eq(bookings.kind, 'player')))
        .for('update');
      if (!booking) throw notFound();
      if (booking.status !== 'confirmed' || booking.startsAt <= new Date()) throw new AppError(409, 'match_over');
      const [court] = await tx.select().from(courts).where(eq(courts.id, booking.courtId));
      const entries = await tx.select().from(bookingPlayers).where(eq(bookingPlayers.bookingId, bookingId));
      return apply(tx, { booking, capacity: matchCapacity(court!.type), entries });
    });
  }

  private requireOrganiser(match: LockedMatch, userId: string) {
    if (match.booking.organiserId !== userId) throw notFound();
  }

  private requireSpot(match: LockedMatch) {
    const joined = match.entries.filter((entry) => entry.status === 'joined').length;
    if (joined >= match.capacity) throw new AppError(409, 'match_full');
  }

  /**
   * For everyone on the way in, under the match's lock. Comes before any other reason to refuse
   * them, or that reason would show a match they should not see.
   */
  private async requireNoBlock(tx: Transaction, match: LockedMatch, userId: string, refusal = notFound) {
    if (await isBlockedWithAny(tx, userId, insideOf(match.entries))) throw refusal();
  }

  private async join(tx: Transaction, match: LockedMatch, userId: string) {
    this.requireSpot(match);
    await this.setEntry(tx, match, userId, 'joined');
    await enterRoom(tx, match.booking.id, userId);
    // Keeps the count right when several people join in one change.
    const entry = match.entries.find((item) => item.userId === userId);
    if (entry) entry.status = 'joined';
  }

  private async setEntry(tx: Transaction, match: LockedMatch, userId: string, status: EntryRow['status']) {
    const entry = match.entries.find((item) => item.userId === userId);
    if (entry) await tx.update(bookingPlayers).set({ status }).where(eq(bookingPlayers.id, entry.id));
    else await tx.insert(bookingPlayers).values({ bookingId: match.booking.id, userId, status });
  }

  // ---- After a change

  /** Only matches that none of these people are in. */
  private withoutBlocked(blocked: ReadonlySet<string>): SQL | undefined {
    if (blocked.size === 0) return undefined;
    const others = alias(bookingPlayers, 'others');
    return notExists(
      this.db
        .select({ id: others.id })
        .from(others)
        .where(and(eq(others.bookingId, bookings.id), eq(others.status, 'joined'), inArray(others.userId, [...blocked]))),
    );
  }

  private async byToken(token: string): Promise<BookingRow> {
    const [booking] = await this.db.select().from(bookings).where(eq(bookings.inviteToken, token));
    if (!booking || booking.status !== 'confirmed' || booking.startsAt <= new Date()) throw notFound();
    return booking;
  }

  private afterJoin(bookingId: string, playerId: string, how: { actor?: UserRow; accepted?: true }): void {
    this.background.run('player joined', async () => {
      const entries = await this.db
        .select()
        .from(bookingPlayers)
        .where(and(eq(bookingPlayers.bookingId, bookingId), eq(bookingPlayers.status, 'joined')));
      const others = entries.flatMap((entry) => (entry.userId && entry.userId !== playerId ? entry.userId : []));
      const player = (await findPlayers(this.db, [playerId])).get(playerId);
      if (!player) return;
      const data = { ...(await this.describe(bookingId)), actor: { id: player.id, name: fullName(player) } };
      if (how.accepted) {
        const [booking] = await this.db.select().from(bookings).where(eq(bookings.id, bookingId));
        await this.notifications.send([playerId], 'match_accepted', await this.describe(bookingId));
        // The organiser just accepted this person, so only the others hear about it.
        await this.notifications.send(others.filter((id) => id !== booking?.organiserId), 'match_joined', data);
      } else {
        await this.notifications.send(others, 'match_joined', data);
      }
      await this.chat.report(bookingId, 'joined', playerId);
    });
  }

  private tell(userIds: string[], type: NotificationType, bookingId: string, actor: UserRow | null): void {
    if (userIds.length === 0) return;
    this.background.run(type, async () => {
      const data = await this.describe(bookingId);
      await this.notifications.send(userIds, type, {
        ...data,
        ...(actor && { actor: { id: actor.id, name: fullName(actor) } }),
      });
    });
  }

  private async tellOrganiser(type: NotificationType, bookingId: string, actor: UserRow): Promise<void> {
    const [booking] = await this.db.select().from(bookings).where(eq(bookings.id, bookingId));
    if (booking?.organiserId) this.tell([booking.organiserId], type, bookingId, actor);
  }

  private async describe(bookingId: string): Promise<NotificationData> {
    const [row] = await this.db
      .select({ booking: bookings, club: clubs })
      .from(bookings)
      .innerJoin(clubs, eq(clubs.id, bookings.clubId))
      .where(eq(bookings.id, bookingId));
    const { date, start } = bookingTime(row!.booking, row!.club.timezone);
    return { match: { id: bookingId, clubName: row!.club.name, date, start } };
  }

  private sendMail(kind: 'invite' | 'accepted', bookingId: string, userIds: string[]): void {
    if (userIds.length === 0) return;
    this.background.run(`match ${kind} email`, async () => {
      const data = await loadMailData(this.db, bookingId);
      if (!data) return;
      const link = `${this.config.APP_URL}/bookings/${bookingId}`;
      const recipients = await this.db.select().from(users).where(inArray(users.id, userIds));
      const make = kind === 'invite' ? matchInviteMail : matchAcceptedMail;
      for (const user of recipients) {
        await this.mailer.send({ to: user.email, ...make(user.locale, user.firstName, data, link) });
      }
    });
  }

  private async changed(userId: string, bookingId: string): Promise<Match> {
    await this.broadcast(bookingId, []);
    return this.get(userId, bookingId);
  }

  /** Its entries, without the invitations and requests that a block hides: those hear of nothing. */
  private async followers(bookingId: string): Promise<EntryRow[]> {
    const entries = await this.db.select().from(bookingPlayers).where(eq(bookingPlayers.bookingId, bookingId));
    const inside = insideOf(entries);
    const following: EntryRow[] = [];
    for (const entry of entries) {
      const isAsked = entry.status === 'invited' || entry.status === 'requested';
      if (isAsked && (await isBlockedWithAny(this.db, entry.userId!, inside))) continue;
      following.push(entry);
    }
    return following;
  }

  /** Tells every browser showing this match to load it again. */
  private async broadcast(bookingId: string, alsoTo: string[]): Promise<void> {
    const entries = await this.followers(bookingId);
    const people = entries.flatMap((entry) => (entry.userId && entry.status !== 'removed' ? entry.userId : []));
    this.realtime.send([...new Set([...people, ...alsoTo])], 'match', bookingId);
  }
}

const isOpen = (match: Match) =>
  match.visibility === 'open' &&
  match.status === 'confirmed' &&
  match.myStatus !== 'removed' &&
  new Date(match.startsAt) > new Date();

/** The players with an account who are in it. */
const insideOf = (entries: readonly EntryRow[]) =>
  entries.flatMap((entry) => (entry.status === 'joined' && entry.userId ? entry.userId : []));
