import type {
  AdminReport,
  FriendsResponse,
  PlayerCard,
  PlayerProfile,
  Relation,
  ReportInput,
} from '@bookpadel/shared';
import { and, count, desc, eq, gt, inArray, isNotNull, isNull, like, lt, ne, notInArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import { isDuplicateKeyError, type Db } from '../../db/client.ts';
import { blocks, bookingPlayers, bookings, friendships, playerProfiles, reports, users } from '../../db/schema.ts';
import { AppError, notFound } from '../../errors.ts';
import type { BackgroundTasks } from '../../lib/background.ts';
import type { Realtime } from '../../lib/realtime.ts';
import type { UserRow } from '../../plugins/session.ts';
import type { ChatService } from '../chat/service.ts';
import type { NotificationService } from '../notifications/service.ts';
import { playerHistory } from '../results/stats.ts';
import { blockedWith, findPlayersFor, fullName, pairKey, sharedMatches, toPlayerSummary } from './players.ts';

const SEARCH_RESULTS = 20;
const REPORTED_MESSAGES = 20;

const emailOf = (person: UserRow) => (person.status === 'deleted' ? '' : person.email);

const contains = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

export class SocialService {
  constructor(
    private readonly db: Db,
    private readonly chat: ChatService,
    private readonly notifications: NotificationService,
    private readonly realtime: Realtime,
    private readonly background: BackgroundTasks,
  ) {}

  /** By name only. Every word must match, so "ana pop" finds Ana Popescu. */
  async search(userId: string, query: string): Promise<PlayerCard[]> {
    const relations = await this.relations(userId);
    const hidden = await blockedWith(this.db, userId);
    const friends = [...relations].filter(([, relation]) => relation === 'friend').map(([id]) => id);
    const words = query.split(/\s+/).slice(0, 4);
    const rows = await this.db
      .select({ user: users, profile: playerProfiles })
      .from(users)
      .innerJoin(playerProfiles, eq(playerProfiles.userId, users.id))
      .where(
        and(
          eq(users.status, 'active'),
          ne(users.id, userId),
          // Before the limit, as with suspended people: otherwise a block changes who else is found.
          notInArray(users.id, [...hidden, '']),
          // Friends are found even when they hide from everyone else.
          or(eq(playerProfiles.isSearchable, true), inArray(users.id, [...friends, ''])),
          ...words.map((word) => or(like(users.firstName, contains(word)), like(users.lastName, contains(word)))),
        ),
      )
      .orderBy(users.firstName, users.lastName, users.id)
      .limit(SEARCH_RESULTS);
    return rows
      .map(({ user, profile }): PlayerCard => ({
        ...toPlayerSummary(user, profile),
        relation: relations.get(user.id) ?? 'none',
      }))
      .sort((a, b) => Number(b.relation === 'friend') - Number(a.relation === 'friend'));
  }

  async profile(userId: string, playerId: string): Promise<PlayerProfile> {
    // Someone who blocked me does not exist for me. Someone I blocked does, so I can undo it.
    const player = (await findPlayersFor(this.db, userId, [playerId])).get(playerId);
    if (!player) throw notFound();
    const [myBlock] = await this.db
      .select()
      .from(blocks)
      .where(and(eq(blocks.blockerId, userId), eq(blocks.blockedId, playerId)));
    const [played] = await this.db
      .select({ total: count() })
      .from(bookingPlayers)
      .innerJoin(bookings, eq(bookings.id, bookingPlayers.bookingId))
      .where(
        and(
          eq(bookingPlayers.userId, playerId),
          eq(bookingPlayers.status, 'joined'),
          eq(bookings.status, 'confirmed'),
          lt(bookings.endsAt, new Date()),
        ),
      );
    const shared = (await sharedMatches(this.db, userId, playerId)).map((row) => row.bookingId);
    const [together] = await this.db
      .select({ total: count() })
      .from(bookings)
      .where(and(inArray(bookings.id, [...shared, '']), eq(bookings.status, 'confirmed'), lt(bookings.endsAt, new Date())));
    return {
      ...player,
      relation: (await this.relations(userId)).get(playerId) ?? 'none',
      matchesPlayed: played!.total,
      matchesTogether: playerId === userId ? 0 : together!.total,
      isBlocked: myBlock !== undefined,
      // What I blocked I do not want to read about.
      history: myBlock ? { levels: [], matches: [] } : await playerHistory(this.db, userId, playerId),
    };
  }

  async friends(userId: string): Promise<FriendsResponse> {
    const relations = await this.relations(userId);
    const blocked = await this.db.select().from(blocks).where(eq(blocks.blockerId, userId));
    const players = await findPlayersFor(this.db, userId, [...relations.keys(), ...blocked.map((row) => row.blockedId)]);
    const byName = (a: { firstName: string }, b: { firstName: string }) => a.firstName.localeCompare(b.firstName, 'ro');
    const withRelation = (wanted: Relation) =>
      [...relations]
        .filter(([id, relation]) => relation === wanted && players.has(id))
        .map(([id, relation]): PlayerCard => ({ ...players.get(id)!, relation }))
        .sort(byName);
    return {
      friends: withRelation('friend'),
      received: withRelation('request_received'),
      sent: withRelation('request_sent'),
      blocked: blocked.flatMap((row) => players.get(row.blockedId) ?? []).sort(byName),
    };
  }

  /** Asks, or accepts when the other person already asked. */
  async addFriend(user: UserRow, otherId: string): Promise<void> {
    if (otherId === user.id || !(await findPlayersFor(this.db, user.id, [otherId])).has(otherId)) throw notFound();
    if ((await blockedWith(this.db, user.id)).has(otherId)) throw new AppError(403, 'cannot_contact');
    const key = pairKey(user.id, otherId);
    const [existing] = await this.db.select().from(friendships).where(eq(friendships.pairKey, key));
    if (existing) {
      if (existing.requesterId === otherId && !existing.acceptedAt) await this.acceptFriend(user, otherId);
      return;
    }
    try {
      await this.db.insert(friendships).values({ pairKey: key, requesterId: user.id, addresseeId: otherId });
    } catch (error) {
      // Both pressed the button at once: then they agree.
      if (isDuplicateKeyError(error)) return this.addFriend(user, otherId);
      throw error;
    }
    this.tell(user, otherId, 'friend_request');
  }

  async acceptFriend(user: UserRow, otherId: string): Promise<void> {
    const [result] = await this.db
      .update(friendships)
      .set({ acceptedAt: new Date() })
      .where(
        and(
          eq(friendships.pairKey, pairKey(user.id, otherId)),
          eq(friendships.addresseeId, user.id),
          isNull(friendships.acceptedAt),
        ),
      );
    if (result.affectedRows === 0) throw notFound();
    this.tell(user, otherId, 'friend_accepted');
  }

  /** Ends a friendship, turns down a request or takes one back. */
  async removeFriend(userId: string, otherId: string): Promise<void> {
    await this.db.delete(friendships).where(eq(friendships.pairKey, pairKey(userId, otherId)));
    this.realtime.send([userId, otherId], 'friends');
  }

  /**
   * Nothing reaches the other person, not even an event: they must not see when it happened.
   * Any player can be blocked, also someone suspended or who blocked this person, so that blocking
   * back works and the answer gives nothing away.
   */
  async block(userId: string, otherId: string): Promise<void> {
    if (otherId === userId || !(await this.isPlayer(otherId))) throw notFound();
    await this.db.transaction(async (tx) => {
      await tx.insert(blocks).ignore().values({ blockerId: userId, blockedId: otherId });
      await tx.delete(friendships).where(eq(friendships.pairKey, pairKey(userId, otherId)));
      // Only in the blocker's own matches. In the other's they are just hidden: if they vanished
      // there, that would give the block away.
      const mine = await tx
        .select({ id: bookings.id })
        .from(bookings)
        .where(and(eq(bookings.organiserId, userId), gt(bookings.startsAt, new Date())));
      await tx
        .delete(bookingPlayers)
        .where(
          and(
            inArray(bookingPlayers.bookingId, [...mine.map((row) => row.id), '']),
            eq(bookingPlayers.userId, otherId),
            inArray(bookingPlayers.status, ['invited', 'requested']),
          ),
        );
    });
    this.realtime.send([userId], 'friends');
  }

  async unblock(userId: string, otherId: string): Promise<void> {
    await this.db.delete(blocks).where(and(eq(blocks.blockerId, userId), eq(blocks.blockedId, otherId)));
    this.realtime.send([userId], 'friends');
  }

  /** Also about someone suspended or who blocked them. */
  async report(userId: string, otherId: string, input: ReportInput): Promise<void> {
    if (otherId === userId || !(await this.isPlayer(otherId))) throw notFound();
    const recent = await this.chat.recentBetween(userId, otherId, REPORTED_MESSAGES);
    await this.db.insert(reports).values({
      ...input,
      reporterId: userId,
      reportedId: otherId,
      messages: recent.map((message) => ({
        isFromReported: message.senderId === otherId,
        body: message.body,
        createdAt: message.createdAt.toISOString(),
      })),
    });
  }

  /** Whatever their status: whom someone may block or report does not depend on it. */
  private async isPlayer(id: string): Promise<boolean> {
    const [player] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, id), eq(users.role, 'player')));
    return player !== undefined;
  }

  async listReports(closed: boolean): Promise<AdminReport[]> {
    const reporter = alias(users, 'reporter');
    const reported = alias(users, 'reported');
    const rows = await this.db
      .select({ report: reports, reporter, reported })
      .from(reports)
      .innerJoin(reporter, eq(reporter.id, reports.reporterId))
      .innerJoin(reported, eq(reported.id, reports.reportedId))
      .where(closed ? isNotNull(reports.closedAt) : isNull(reports.closedAt))
      .orderBy(desc(reports.createdAt))
      .limit(200);
    return rows.map(({ report, ...people }) => ({
      id: report.id,
      reason: report.reason,
      details: report.details,
      createdAt: report.createdAt.toISOString(),
      isClosed: report.closedAt !== null,
      reporter: { id: people.reporter.id, name: fullName(people.reporter), email: emailOf(people.reporter) },
      reported: {
        id: people.reported.id,
        name: fullName(people.reported),
        email: emailOf(people.reported),
        isSuspended: people.reported.status === 'suspended',
        isDeleted: people.reported.status === 'deleted',
      },
      messages: report.messages,
    }));
  }

  async closeReport(reportId: string): Promise<void> {
    await this.db.update(reports).set({ closedAt: new Date() }).where(and(eq(reports.id, reportId), isNull(reports.closedAt)));
  }

  /** Suspended people are logged out everywhere and cannot log in. Lifting it brings no session back. */
  async setSuspended(playerId: string, suspended: boolean): Promise<void> {
    const [result] = await this.db
      .update(users)
      .set(suspended ? { status: 'suspended', sessionEpoch: sql`${users.sessionEpoch} + 1` } : { status: 'active' })
      // A deleted account never comes back.
      .where(and(eq(users.id, playerId), eq(users.role, 'player'), ne(users.status, 'deleted')));
    if (result.affectedRows === 0) throw notFound();
    if (suspended) this.realtime.disconnect(playerId);
  }

  private async relations(userId: string): Promise<Map<string, Relation>> {
    const rows = await this.db
      .select()
      .from(friendships)
      .where(or(eq(friendships.requesterId, userId), eq(friendships.addresseeId, userId)));
    return new Map(
      rows.map((row) => {
        const isMine = row.requesterId === userId;
        const relation: Relation = row.acceptedAt ? 'friend' : isMine ? 'request_sent' : 'request_received';
        return [isMine ? row.addresseeId : row.requesterId, relation];
      }),
    );
  }

  private tell(user: UserRow, otherId: string, type: 'friend_request' | 'friend_accepted'): void {
    this.realtime.send([user.id, otherId], 'friends');
    this.background.run(type, () =>
      this.notifications.send([otherId], type, { actor: { id: user.id, name: fullName(user) } }),
    );
  }
}
