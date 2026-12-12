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
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, ne, notInArray, or, sql } from 'drizzle-orm';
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
import { blockedWith, findPlayers, fullName } from '../social/players.ts';
import { loadMatches } from './load.ts';

type EntryRow = typeof bookingPlayers.$inferSelect;

/** A match locked for a change: nobody else can join or leave until we are done. */
interface LockedMatch {
  booking: BookingRow;
  capacity: number;
  entries: EntryRow[];
}

const PAGE = 20;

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
    const upcoming = and(gt(bookings.endsAt, now), eq(bookings.status, 'confirmed'));
    const rows = await this.db
      .select({ id: bookings.id })
      .from(bookingPlayers)
      .innerJoin(bookings, eq(bookings.id, bookingPlayers.bookingId))
      .where(
        and(
          eq(bookingPlayers.userId, userId),
          scope === 'pending'
            ? and(inArray(bookingPlayers.status, ['invited', 'requested']), upcoming, gt(bookings.startsAt, now))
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

  /** People in the match always see it; everyone else only while it is open to them. */
  async get(userId: string, bookingId: string): Promise<Match> {
    const [match] = await loadMatches(this.db, this.payments, userId, [bookingId]);
    if (!match) throw notFound();
    const isInside = match.myStatus !== null && match.myStatus !== 'declined' && match.myStatus !== 'removed';
    if (!isInside && !(await this.isOpenTo(userId, match))) throw notFound();
    return match;
  }

  async searchOpen(user: UserRow, input: z.output<typeof openMatchesSchema>): Promise<OpenMatchesResponse> {
    const [profile] = await this.db.select().from(playerProfiles).where(eq(playerProfiles.userId, user.id));
    const blocked = await blockedWith(this.db, user.id);
    const mine = await this.db
      .select({ id: bookingPlayers.bookingId })
      .from(bookingPlayers)
      .where(and(eq(bookingPlayers.userId, user.id), ne(bookingPlayers.status, 'declined')));
    const joined = this.db
      .select({ bookingId: bookingPlayers.bookingId, total: sql<number>`count(*)`.as('total') })
      .from(bookingPlayers)
      .where(eq(bookingPlayers.status, 'joined'))
      .groupBy(bookingPlayers.bookingId)
      .as('joined');
    const level = profile?.level ?? null;
    const rows = await this.db
      .select({ id: bookings.id })
      .from(bookings)
      .innerJoin(clubs, eq(clubs.id, bookings.clubId))
      .innerJoin(courts, eq(courts.id, bookings.courtId))
      .innerJoin(users, eq(users.id, bookings.organiserId))
      .innerJoin(joined, eq(joined.bookingId, bookings.id))
      .where(
        and(
          eq(bookings.visibility, 'open'),
          eq(bookings.status, 'confirmed'),
          gt(bookings.startsAt, new Date()),
          eq(users.status, 'active'),
          lt(joined.total, sql`case ${courts.type} when 'double' then ${matchCapacity('double')} else ${matchCapacity('single')} end`),
          notInArray(bookings.organiserId, [...blocked, '']),
          notInArray(bookings.id, [...mine.map((row) => row.id), '']),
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
    const players = await findPlayers(this.db, userIds);
    const blocked = await blockedWith(this.db, user.id);
    if (userIds.some((id) => !players.has(id) || blocked.has(id))) throw new AppError(403, 'cannot_contact');
    const invited = await this.change(bookingId, async (tx, match) => {
      this.requireOrganiser(match, user.id);
      const wanted = [...players.keys()].filter((id) => {
        const status = match.entries.find((entry) => entry.userId === id)?.status;
        return status !== 'joined' && status !== 'invited';
      });
      const open = match.entries.filter((entry) => entry.status === 'invited').length;
      if (open + wanted.length > MAX_OPEN_INVITES) throw new AppError(409, 'too_many_invites');
      const result: { id: string; wasRequested: boolean }[] = [];
      for (const id of wanted) {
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
    if (!visible || !(await this.isOpenTo(user.id, visible))) throw notFound();
    const [profile] = await this.db.select().from(playerProfiles).where(eq(playerProfiles.userId, user.id));
    const outcome = await this.change(bookingId, async (tx, match) => {
      const { booking } = match;
      if (booking.visibility !== 'open') throw notFound();
      const entry = match.entries.find((item) => item.userId === user.id);
      if (entry?.status === 'removed') throw notFound();
      if (entry?.status === 'joined' || entry?.status === 'requested') throw new AppError(409, 'already_in_match');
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

  async previewLink(token: string): Promise<InvitePreview> {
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
    const { id, organiserId } = await this.byToken(token);
    if ((await blockedWith(this.db, user.id)).has(organiserId!)) throw notFound();
    const joined = await this.change(id, async (tx, match) => {
      if (match.booking.inviteToken !== token) throw notFound();
      const status = match.entries.find((entry) => entry.userId === user.id)?.status;
      if (status === 'removed') throw notFound();
      if (status === 'joined') return false;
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
      await this.join(tx, match, entry.userId);
      return entry.userId;
    });
    this.afterJoin(bookingId, playerId, { accepted: true });
    this.sendMail('accepted', bookingId, [playerId]);
    return this.changed(user.id, bookingId);
  }

  /** The organiser takes someone out: a player, a guest, an invitation or a request. */
  async remove(user: UserRow, bookingId: string, entryId: string): Promise<Match> {
    const entry = await this.change(bookingId, async (tx, match) => {
      this.requireOrganiser(match, user.id);
      const found = match.entries.find((item) => item.id === entryId);
      if (!found || found.status === 'removed' || found.userId === user.id) throw notFound();
      await this.payments.playerLeaves(tx, match.booking, found, true);
      if (!found.userId || found.status === 'invited' || found.status === 'declined') {
        await tx.delete(bookingPlayers).where(eq(bookingPlayers.id, found.id));
      } else {
        await this.setEntry(tx, match, found.userId, 'removed');
        await leaveRoom(tx, bookingId, found.userId);
      }
      return found;
    });
    if (entry.userId && entry.status === 'joined') {
      this.tell([entry.userId], 'match_removed', bookingId, user);
      this.background.run('room event', () => this.chat.report(bookingId, 'removed', entry.userId!));
    } else if (entry.userId && entry.status === 'requested') {
      this.tell([entry.userId], 'match_rejected', bookingId, user);
    }
    this.payments.followUp(bookingId);
    await this.broadcast(bookingId, entry.userId ? [entry.userId] : []);
    return this.get(user.id, bookingId);
  }

  /** Also takes back a request to join. The organiser cannot leave, only cancel. */
  async leave(user: UserRow, bookingId: string): Promise<void> {
    const status = await this.change(bookingId, async (tx, match) => {
      const entry = match.entries.find((item) => item.userId === user.id);
      const canLeave = entry?.status === 'joined' || entry?.status === 'requested';
      if (!entry || !canLeave || match.booking.organiserId === user.id) throw notFound();
      await this.payments.playerLeaves(tx, match.booking, entry, false);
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

  /** Everyone in the match hears about it, except the person who cancelled. */
  async cancelled(bookingId: string, by: UserRow | null): Promise<void> {
    const entries = await this.db.select().from(bookingPlayers).where(eq(bookingPlayers.bookingId, bookingId));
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

  private async isOpenTo(userId: string, match: Match): Promise<boolean> {
    const isOpen = match.visibility === 'open' && match.status === 'confirmed' && new Date(match.startsAt) > new Date();
    if (!isOpen || match.myStatus === 'removed') return false;
    const organiserId = match.players.find((entry) => entry.isOrganiser)?.player?.id;
    return !!organiserId && !(await blockedWith(this.db, userId)).has(organiserId);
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

  /** Tells every browser showing this match to load it again. */
  private async broadcast(bookingId: string, alsoTo: string[]): Promise<void> {
    const entries = await this.db.select().from(bookingPlayers).where(eq(bookingPlayers.bookingId, bookingId));
    const people = entries.flatMap((entry) => (entry.userId && entry.status !== 'removed' ? entry.userId : []));
    this.realtime.send([...new Set([...people, ...alsoTo])], 'match', bookingId);
  }
}
