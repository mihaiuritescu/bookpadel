import type { ChatMessage, ContactResponse, Conversation, MessagesResponse, RoomEvent } from '@bookpadel/shared';
import { and, asc, count, countDistinct, desc, eq, gt, inArray, isNull, lt, max, ne, notInArray, or } from 'drizzle-orm';
import { transactionWithRetry, type Db, type Transaction } from '../../db/client.ts';
import { bookings, clubs, conversationMembers, conversations, messages, users } from '../../db/schema.ts';
import { AppError, notFound } from '../../errors.ts';
import { imageUrl } from '../../lib/images.ts';
import { groupBy } from '../../lib/group-by.ts';
import type { Realtime } from '../../lib/realtime.ts';
import { bookingTime } from '../bookings/time.ts';
import { areFriends, blockedWith, findPlayers, findPlayersFor, pairKey, sharedMatches } from '../social/players.ts';

type ConversationRow = typeof conversations.$inferSelect;
type AnyDb = Db | Transaction;

const PAGE = 40;
const SHOWN_CONVERSATIONS = 100;

/** A request that was turned down no longer exists for the person who turned it down. */
const visibleTo = (userId: string) => or(ne(conversations.status, 'declined'), eq(conversations.requestedBy, userId));

export class ChatService {
  constructor(
    private readonly db: Db,
    private readonly realtime: Realtime,
  ) {}

  async list(userId: string): Promise<Conversation[]> {
    const rows = await this.db
      .select({ conversation: conversations })
      .from(conversationMembers)
      .innerJoin(conversations, eq(conversations.id, conversationMembers.conversationId))
      .where(and(eq(conversationMembers.userId, userId), visibleTo(userId)))
      .orderBy(desc(conversations.lastMessageAt))
      .limit(SHOWN_CONVERSATIONS);
    return this.describe(userId, rows.map((row) => row.conversation));
  }

  async get(userId: string, conversationId: string): Promise<Conversation> {
    const conversation = await this.forMember(this.db, userId, conversationId);
    return (await this.describe(userId, [conversation]))[0]!;
  }

  async countUnread(userId: string): Promise<number> {
    const [row] = await this.db
      .select({ total: countDistinct(messages.conversationId) })
      .from(conversationMembers)
      .innerJoin(conversations, eq(conversations.id, conversationMembers.conversationId))
      .innerJoin(messages, eq(messages.conversationId, conversations.id))
      .where(and(eq(conversationMembers.userId, userId), visibleTo(userId), isUnread(userId)));
    return row!.total;
  }

  /** Newest page, or the one before a given message. */
  async history(userId: string, conversationId: string, before?: string): Promise<MessagesResponse> {
    await this.forMember(this.db, userId, conversationId);
    const rows = await this.withSender()
      .where(and(eq(messages.conversationId, conversationId), before ? lt(messages.id, before) : undefined))
      .orderBy(desc(messages.id))
      .limit(PAGE + 1);
    return { messages: rows.slice(0, PAGE).reverse().map(toMessage), hasMore: rows.length > PAGE };
  }

  /**
   * Everything this person can read, whole, and what they wrote in matches whose chat they left.
   * The same rules as the list and the history, without their pages.
   */
  async readableBy(userId: string) {
    const readable = and(eq(conversationMembers.userId, userId), visibleTo(userId));
    const rows = await this.db
      .select({ conversation: conversations })
      .from(conversationMembers)
      .innerJoin(conversations, eq(conversations.id, conversationMembers.conversationId))
      .where(readable)
      .orderBy(asc(conversations.createdAt), asc(conversations.id));
    const ids = rows.map((row) => row.conversation.id);
    const written = await this.withSender()
      .where(inArray(messages.conversationId, [...ids, '']))
      .orderBy(asc(messages.id));
    const writtenIn = groupBy(written.map(toMessage), (message) => message.conversationId);
    const described = await this.describe(userId, rows.map((row) => row.conversation));

    const left = await this.db
      .select({ message: messages, booking: bookings, club: clubs })
      .from(messages)
      .innerJoin(conversations, eq(conversations.id, messages.conversationId))
      .innerJoin(bookings, eq(bookings.id, conversations.bookingId))
      .innerJoin(clubs, eq(clubs.id, bookings.clubId))
      .where(and(eq(messages.senderId, userId), isNull(messages.event), notInArray(messages.conversationId, [...ids, ''])))
      .orderBy(asc(messages.id));

    return {
      current: described.map((conversation) => ({ conversation, messages: writtenIn.get(conversation.id) ?? [] })),
      left: left.map(({ message, booking, club }) => {
        const { id, date, start } = bookingTime(booking, club.timezone);
        return { match: { id, date, start, clubName: club.name }, body: message.body, createdAt: message.createdAt };
      }),
    };
  }

  async contact(userId: string, otherId: string): Promise<ContactResponse> {
    const player = (await findPlayersFor(this.db, userId, [otherId])).get(otherId);
    if (!player || otherId === userId) throw notFound();
    const [existing] = await this.db
      .select({ id: conversations.id })
      .from(conversations)
      .where(and(eq(conversations.pairKey, pairKey(userId, otherId)), visibleTo(userId)));
    const isBlocked = (await blockedWith(this.db, userId)).has(otherId);
    const mode = isBlocked ? 'blocked' : (await this.knowEachOther(this.db, userId, otherId)) ? 'open' : 'request';
    return { player, conversationId: existing?.id ?? null, mode };
  }

  /** The first message to someone. Between strangers it is a request: one message until they answer. */
  async startDirect(
    senderId: string,
    recipientId: string,
    body: string,
    beforeRequest: () => Promise<void>,
  ): Promise<ChatMessage> {
    if (recipientId === senderId || !(await findPlayersFor(this.db, senderId, [recipientId])).has(recipientId)) throw notFound();
    const key = pairKey(senderId, recipientId);
    const [existing] = await this.db.select().from(conversations).where(eq(conversations.pairKey, key));
    if (!existing) {
      if ((await blockedWith(this.db, senderId)).has(recipientId)) throw new AppError(403, 'cannot_contact');
      const isRequest = !(await this.knowEachOther(this.db, senderId, recipientId));
      if (isRequest) await beforeRequest();
      await transactionWithRetry(this.db, async (tx) => {
        // When both write first at the same moment, the second one finds the first one's row.
        const [result] = await tx
          .insert(conversations)
          .ignore()
          .values({
            type: 'direct',
            pairKey: key,
            status: isRequest ? 'request' : 'open',
            requestedBy: isRequest ? senderId : null,
          });
        if (result.affectedRows === 0) return;
        const [created] = await tx.select({ id: conversations.id }).from(conversations).where(eq(conversations.pairKey, key));
        await tx.insert(conversationMembers).values(
          [senderId, recipientId].map((userId) => ({ conversationId: created!.id, userId })),
        );
      });
    }
    const [conversation] = await this.db
      .select({ id: conversations.id })
      .from(conversations)
      .where(eq(conversations.pairKey, key));
    return this.send(senderId, conversation!.id, body);
  }

  async send(senderId: string, conversationId: string, body: string): Promise<ChatMessage> {
    const id = await transactionWithRetry(this.db, async (tx) => {
      const [locked] = await tx.select().from(conversations).where(eq(conversations.id, conversationId)).for('update');
      if (!locked) throw notFound();
      await this.forMember(tx, senderId, conversationId, true);
      if (locked.type === 'direct') await this.checkDirect(tx, locked, senderId);
      return this.write(tx, { conversationId, senderId, body });
    });
    return this.deliver(id);
  }

  /** "Ana joined": written by the match itself. */
  async report(bookingId: string, event: RoomEvent, subjectId: string): Promise<void> {
    const [room] = await this.db.select().from(conversations).where(eq(conversations.bookingId, bookingId));
    if (!room) return;
    const id = await this.db.transaction((tx) =>
      this.write(tx, { conversationId: room.id, senderId: subjectId, body: '', event }),
    );
    await this.deliver(id);
  }

  async markRead(userId: string, conversationId: string, messageId: string): Promise<void> {
    await this.forMember(this.db, userId, conversationId);
    const [message] = await this.db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.id, messageId), eq(messages.conversationId, conversationId)));
    if (!message) throw notFound();
    const [result] = await this.db
      .update(conversationMembers)
      .set({ lastReadId: messageId })
      .where(
        and(
          eq(conversationMembers.conversationId, conversationId),
          eq(conversationMembers.userId, userId),
          lt(conversationMembers.lastReadId, messageId),
        ),
      );
    if (result.affectedRows > 0) this.realtime.send([userId], 'conversation', conversationId);
  }

  async answerRequest(userId: string, conversationId: string, accept: boolean): Promise<void> {
    const conversation = await this.forMember(this.db, userId, conversationId);
    if (conversation.status !== 'request' || conversation.requestedBy === userId) throw notFound();
    // Turning it down is silent, accepting would reach someone who cannot be reached.
    if (accept) await this.requireReachable(this.db, userId, conversation.requestedBy!);
    await this.db
      .update(conversations)
      .set(accept ? { status: 'open', requestedBy: null } : { status: 'declined' })
      .where(and(eq(conversations.id, conversationId), eq(conversations.status, 'request')));
    // The person who asked only finds out when the answer is yes.
    const told = accept ? await this.memberIds(conversationId) : [userId];
    this.realtime.send(told, 'conversation', conversationId);
  }

  /** The last things two people wrote to each other, as evidence for a report. */
  async recentBetween(a: string, b: string, limit: number) {
    const rows = await this.db
      .select({ message: messages })
      .from(messages)
      .innerJoin(conversations, eq(conversations.id, messages.conversationId))
      .where(eq(conversations.pairKey, pairKey(a, b)))
      .orderBy(desc(messages.id))
      .limit(limit);
    return rows.reverse().map(({ message }) => message);
  }

  private async checkDirect(tx: Transaction, conversation: ConversationRow, senderId: string): Promise<void> {
    const members = await tx
      .select({ userId: conversationMembers.userId })
      .from(conversationMembers)
      .where(eq(conversationMembers.conversationId, conversation.id));
    const otherId = members.find((member) => member.userId !== senderId)!.userId;
    await this.requireReachable(tx, senderId, otherId);
    if (conversation.status === 'open') return;
    const isMyRequest = conversation.requestedBy === senderId;
    if (isMyRequest && !(await this.knowEachOther(tx, senderId, otherId))) {
      const [sent] = await tx
        .select({ total: count() })
        .from(messages)
        .where(and(eq(messages.conversationId, conversation.id), eq(messages.senderId, senderId)));
      // Also when it was turned down: the sender is not told.
      if (sent!.total > 0) throw new AppError(409, 'request_pending');
      return;
    }
    // Answering a request accepts it, and people who meet can talk.
    await tx.update(conversations).set({ status: 'open', requestedBy: null }).where(eq(conversations.id, conversation.id));
  }

  /** One answer for a block and a suspension, so that neither can be told from the other. */
  private async requireReachable(db: AnyDb, userId: string, otherId: string): Promise<void> {
    const [players, blocked] = [await findPlayers(db, [otherId]), await blockedWith(db, userId)];
    if (!players.has(otherId) || blocked.has(otherId)) throw new AppError(403, 'cannot_contact');
  }

  private async knowEachOther(db: AnyDb, a: string, b: string): Promise<boolean> {
    return (await areFriends(db, a, b)) || (await sharedMatches(db, a, b)).length > 0;
  }

  private async write(tx: Transaction, values: typeof messages.$inferInsert): Promise<string> {
    const [created] = await tx.insert(messages).values(values).$returningId();
    await tx.update(conversations).set({ lastMessageAt: new Date() }).where(eq(conversations.id, values.conversationId));
    return created!.id;
  }

  private async deliver(messageId: string): Promise<ChatMessage> {
    const [row] = await this.withSender().where(eq(messages.id, messageId));
    const message = toMessage(row!);
    this.realtime.send(await this.memberIds(message.conversationId), 'message', message);
    return message;
  }

  private async memberIds(conversationId: string): Promise<string[]> {
    const rows = await this.db
      .select({ userId: conversationMembers.userId })
      .from(conversationMembers)
      .where(eq(conversationMembers.conversationId, conversationId));
    return rows.map((row) => row.userId);
  }

  private async forMember(db: AnyDb, userId: string, conversationId: string, evenIfDeclined = false) {
    const [row] = await db
      .select({ conversation: conversations })
      .from(conversationMembers)
      .innerJoin(conversations, eq(conversations.id, conversationMembers.conversationId))
      .where(
        and(
          eq(conversationMembers.userId, userId),
          eq(conversationMembers.conversationId, conversationId),
          evenIfDeclined ? undefined : visibleTo(userId),
        ),
      );
    if (!row) throw notFound();
    return row.conversation;
  }

  private withSender() {
    return this.db
      .select({ message: messages, sender: users })
      .from(messages)
      .leftJoin(users, eq(users.id, messages.senderId))
      .$dynamic();
  }

  private async describe(userId: string, rows: ConversationRow[]): Promise<Conversation[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((row) => row.id);
    const lastIds = await this.db
      .select({ id: max(messages.id) })
      .from(messages)
      .where(inArray(messages.conversationId, ids))
      .groupBy(messages.conversationId);
    const last = lastIds.length > 0 ? await this.withSender().where(inArray(messages.id, lastIds.map((row) => row.id!))) : [];
    const unread = await this.db
      .select({ id: messages.conversationId, total: count() })
      .from(messages)
      .innerJoin(
        conversationMembers,
        and(eq(conversationMembers.conversationId, messages.conversationId), eq(conversationMembers.userId, userId)),
      )
      .where(and(inArray(messages.conversationId, ids), isUnread(userId)))
      .groupBy(messages.conversationId);
    const others = await this.db
      .select()
      .from(conversationMembers)
      .where(and(inArray(conversationMembers.conversationId, ids), ne(conversationMembers.userId, userId)));
    const directIds = new Set(rows.filter((row) => row.type === 'direct').map((row) => row.id));
    const otherIds = others.filter((member) => directIds.has(member.conversationId));
    // Suspended people, and who blocked this person, keep only their name here, so that a conversation does not lose it.
    const people = await this.db.query.users.findMany({
      where: inArray(users.id, [...otherIds.map((member) => member.userId), '']),
    });
    const players = await findPlayersFor(this.db, userId, otherIds.map((member) => member.userId));
    const blockedIds = await blockedWith(this.db, userId);
    const bookingIds = rows.flatMap((row) => row.bookingId ?? []);
    const matches = await this.db
      .select({ booking: bookings, club: clubs })
      .from(bookings)
      .innerJoin(clubs, eq(clubs.id, bookings.clubId))
      .where(inArray(bookings.id, [...bookingIds, '']));

    return rows.map((row): Conversation => {
      const otherId = otherIds.find((member) => member.conversationId === row.id)?.userId;
      const person = people.find((user) => user.id === otherId);
      const match = matches.find((item) => item.booking.id === row.bookingId);
      const message = last.find((item) => item.message.conversationId === row.id);
      const time = match && bookingTime(match.booking, match.club.timezone);
      return {
        id: row.id,
        type: row.type,
        other: person
          ? (players.get(person.id) ?? {
              id: person.id,
              firstName: person.firstName,
              lastName: person.lastName,
              avatarUrl: null,
              level: null,
              preferredSide: null,
            })
          : null,
        match: time
          ? {
              id: time.id,
              date: time.date,
              start: time.start,
              duration: time.duration,
              status: time.status,
              clubName: match.club.name,
            }
          : null,
        request: row.status === 'open' ? null : row.requestedBy === userId ? 'sent' : 'received',
        isBlocked: otherId !== undefined && (blockedIds.has(otherId) || !players.has(otherId)),
        lastMessage: message ? toMessage(message) : null,
        unread: unread.find((item) => item.id === row.id)?.total ?? 0,
      };
    });
  }
}

/** Newer than what I read, written by someone else. Needs `conversationMembers` joined for that person. */
function isUnread(userId: string) {
  return and(
    gt(messages.id, conversationMembers.lastReadId),
    isNull(messages.event),
    or(isNull(messages.senderId), ne(messages.senderId, userId)),
  );
}

function toMessage({ message, sender }: { message: typeof messages.$inferSelect; sender: typeof users.$inferSelect | null }): ChatMessage {
  return {
    id: message.id,
    conversationId: message.conversationId,
    sender: sender && {
      id: sender.id,
      firstName: sender.firstName,
      lastName: sender.lastName,
      avatarUrl: sender.avatarFile && imageUrl('avatars', sender.avatarFile),
    },
    event: message.event,
    body: message.hiddenAt ? '' : message.body,
    isDeleted: message.hiddenAt !== null,
    createdAt: message.createdAt.toISOString(),
  };
}

/** Room membership follows the match's player list, inside the same transaction. */
export async function enterRoom(tx: Transaction, bookingId: string, userId: string): Promise<void> {
  const [room] = await tx.select({ id: conversations.id }).from(conversations).where(eq(conversations.bookingId, bookingId));
  if (!room) return;
  // Someone new does not start with the whole history marked as unread.
  const [last] = await tx.select({ id: max(messages.id) }).from(messages).where(eq(messages.conversationId, room.id));
  await tx
    .insert(conversationMembers)
    .ignore()
    .values({ conversationId: room.id, userId, lastReadId: last?.id ?? '' });
}

export async function leaveRoom(tx: Transaction, bookingId: string, userId: string): Promise<void> {
  const [room] = await tx.select({ id: conversations.id }).from(conversations).where(eq(conversations.bookingId, bookingId));
  if (!room) return;
  await tx
    .delete(conversationMembers)
    .where(and(eq(conversationMembers.conversationId, room.id), eq(conversationMembers.userId, userId)));
}
