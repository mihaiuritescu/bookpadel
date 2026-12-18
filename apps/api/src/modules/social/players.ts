import type { PlayerSummary } from '@bookpadel/shared';
import { and, eq, inArray, isNotNull, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import type { Db, Transaction } from '../../db/client.ts';
import { blocks, bookingPlayers, friendships, playerProfiles, users } from '../../db/schema.ts';
import { imageUrl } from '../../lib/images.ts';

type UserRow = typeof users.$inferSelect;
type ProfileRow = typeof playerProfiles.$inferSelect;
type AnyDb = Db | Transaction;

/** The only details about a player that other players can see. */
export const toPlayerSummary = (user: UserRow, profile: ProfileRow | null): PlayerSummary => ({
  id: user.id,
  firstName: user.firstName,
  lastName: user.lastName,
  avatarUrl: user.avatarFile && imageUrl('avatars', user.avatarFile),
  level: profile?.level ?? null,
  preferredSide: profile?.preferredSide ?? null,
});

/** Empty for a deleted player. */
export const fullName = (person: { firstName: string; lastName: string }) => `${person.firstName} ${person.lastName}`.trim();

/** Both ids in a fixed order, so each pair of people has one key. */
export const pairKey = (a: string, b: string) => [a, b].sort().join(':');

/** Active players by id. Anyone else is treated as if they did not exist. */
export async function findPlayers(db: AnyDb, ids: readonly string[]): Promise<Map<string, PlayerSummary>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ user: users, profile: playerProfiles })
    .from(users)
    .leftJoin(playerProfiles, eq(playerProfiles.userId, users.id))
    .where(and(inArray(users.id, [...ids]), eq(users.role, 'player'), eq(users.status, 'active')));
  return new Map(rows.map(({ user, profile }) => [user.id, toPlayerSummary(user, profile)]));
}

/**
 * Players as this person may find them. Someone who blocked them is left out, so that a block looks
 * exactly like a suspension. Unless they had blocked that one first: their own block they can see.
 */
export async function findPlayersFor(db: AnyDb, viewerId: string, ids: readonly string[]): Promise<Map<string, PlayerSummary>> {
  const players = await findPlayers(db, ids);
  for (const id of await hiddenFrom(db, viewerId)) players.delete(id);
  return players;
}

/**
 * Everyone who blocked this person, unless this person had blocked them first. Blocking back
 * then changes nothing they can see: a suspended player stays out of sight when blocked, too.
 */
export async function hiddenFrom(db: AnyDb, viewerId: string): Promise<Set<string>> {
  const rows = await db
    .select()
    .from(blocks)
    .where(or(eq(blocks.blockerId, viewerId), eq(blocks.blockedId, viewerId)));
  const mine = new Map(rows.flatMap((row) => (row.blockerId === viewerId ? [[row.blockedId, row.createdAt] as const] : [])));
  return new Set(
    rows.flatMap((row) => {
      if (row.blockedId !== viewerId) return [];
      const myBlock = mine.get(row.blockerId);
      return myBlock && myBlock <= row.createdAt ? [] : [row.blockerId];
    }),
  );
}

/** Everyone who blocked this person or was blocked by them. */
export async function blockedWith(db: AnyDb, userId: string): Promise<Set<string>> {
  const rows = await db
    .select()
    .from(blocks)
    .where(or(eq(blocks.blockerId, userId), eq(blocks.blockedId, userId)));
  return new Set(rows.map((row) => (row.blockerId === userId ? row.blockedId : row.blockerId)));
}

/** Whether this person and any of the others blocked each other, whoever did it. */
export async function isBlockedWithAny(db: AnyDb, userId: string, others: readonly string[]): Promise<boolean> {
  const blocked = await blockedWith(db, userId);
  return others.some((id) => blocked.has(id));
}

export async function areFriends(db: AnyDb, a: string, b: string): Promise<boolean> {
  const [row] = await db
    .select({ acceptedAt: friendships.acceptedAt })
    .from(friendships)
    .where(and(eq(friendships.pairKey, pairKey(a, b)), isNotNull(friendships.acceptedAt)));
  return row !== undefined;
}

export async function sharedMatches(db: AnyDb, a: string, b: string) {
  const mine = alias(bookingPlayers, 'mine');
  const theirs = alias(bookingPlayers, 'theirs');
  return db
    .select({ bookingId: mine.bookingId })
    .from(mine)
    .innerJoin(theirs, eq(theirs.bookingId, mine.bookingId))
    .where(and(eq(mine.userId, a), eq(theirs.userId, b), eq(mine.status, 'joined'), eq(theirs.status, 'joined')));
}
