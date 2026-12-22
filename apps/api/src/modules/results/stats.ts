import {
  POINTS_PER_SET,
  POINTS_PER_WIN,
  PROFILE_MATCHES_SHOWN,
  RANKING_SHOWN,
  type ClubRanking,
  type HistoryMatch,
  type PlayerHistory,
  type PlayerStats,
  type RankingEntry,
  type RankingPeriod,
  type StatsCompanion,
} from '@bookpadel/shared';
import { and, eq, gte, inArray, isNotNull } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { bookings, clubs, matchResultPlayers, matchResults, playerProfiles } from '../../db/schema.ts';
import { notFound } from '../../errors.ts';
import { findPlayersFor, fullName } from '../social/players.ts';

const FORM_LENGTH = 5;
const LEVELS_SHOWN = 20;
const COMPANIONS_SHOWN = 3;
const DAY_MS = 24 * 60 * 60 * 1000;
/** "This month" is the last 30 days: nobody starts from zero on the first. */
const MONTH_DAYS = 30;

const confirmed = eq(matchResults.status, 'confirmed');

/** What a player's confirmed matches add up to, friendly ones included. */
export async function playerStats(db: Db, userId: string): Promise<PlayerStats> {
  const mine = await db
    .select({ row: matchResultPlayers, result: matchResults, startsAt: bookings.startsAt })
    .from(matchResultPlayers)
    .innerJoin(matchResults, eq(matchResults.id, matchResultPlayers.resultId))
    .innerJoin(bookings, eq(bookings.id, matchResults.bookingId))
    .where(and(eq(matchResultPlayers.userId, userId), confirmed, eq(bookings.status, 'confirmed')));
  mine.sort((first, second) => second.startsAt.getTime() - first.startsAt.getTime());

  const stats: PlayerStats = {
    played: 0,
    won: 0,
    lost: 0,
    winRate: null,
    setsWon: 0,
    setsLost: 0,
    competitivePlayed: 0,
    competitiveWon: 0,
    form: [],
    streak: 0,
    partners: [],
    rivals: [],
    levels: [],
  };
  stats.levels = [...mine]
    .reverse()
    .flatMap(({ row, startsAt }) =>
      row.levelAfter === null || row.levelBefore === null
        ? []
        : [{ date: startsAt.toISOString().slice(0, 10), level: row.levelAfter, before: row.levelBefore }],
    )
    .slice(-LEVELS_SHOWN);
  for (const { row, result } of mine) {
    const isWin = result.winner === row.team;
    stats.played++;
    if (isWin) stats.won++;
    else stats.lost++;
    stats.setsWon += row.team === 'a' ? result.setsA : result.setsB;
    stats.setsLost += row.team === 'a' ? result.setsB : result.setsA;
    if (result.isCompetitive) {
      stats.competitivePlayed++;
      if (isWin) stats.competitiveWon++;
    }
    if (stats.form.length < FORM_LENGTH) stats.form.push(isWin ? 'won' : 'lost');
  }
  stats.winRate = stats.played === 0 ? null : Math.round((stats.won / stats.played) * 100);
  const first = mine[0];
  if (first) {
    const latest = first.result.winner === first.row.team;
    let run = 0;
    for (const { row, result } of mine) {
      if ((result.winner === row.team) !== latest) break;
      run++;
    }
    stats.streak = latest ? run : -run;
  }

  if (mine.length === 0) return stats;
  const together = await db
    .select()
    .from(matchResultPlayers)
    .where(
      and(
        inArray(
          matchResultPlayers.resultId,
          mine.map(({ row }) => row.resultId),
        ),
        isNotNull(matchResultPlayers.userId),
      ),
    );
  const partners = new Map<string, { played: number; won: number }>();
  const rivals = new Map<string, { played: number; won: number }>();
  for (const { row, result } of mine) {
    const isWin = result.winner === row.team;
    for (const person of together) {
      if (person.resultId !== row.resultId || person.userId === userId) continue;
      const list = person.team === row.team ? partners : rivals;
      const entry = list.get(person.userId!) ?? { played: 0, won: 0 };
      entry.played++;
      if (isWin) entry.won++;
      list.set(person.userId!, entry);
    }
  }
  const people = await findPlayersFor(db, userId, [...partners.keys(), ...rivals.keys()]);
  const top = (list: Map<string, { played: number; won: number }>): StatsCompanion[] =>
    [...list.entries()]
      .flatMap(([id, counts]) => {
        const player = people.get(id);
        return player ? [{ player, ...counts }] : [];
      })
      .sort((a, b) => b.played - a.played || b.won - a.won || fullName(a.player).localeCompare(fullName(b.player)))
      .slice(0, COMPANIONS_SHOWN);
  stats.partners = top(partners);
  stats.rivals = top(rivals);
  return stats;
}

/**
 * The latest confirmed matches of a player and their level over the last competitive ones, for
 * other players to see. Both are limited by `PROFILE_MATCHES_SHOWN`; at 0 nothing is even read.
 */
export async function playerHistory(
  db: Db,
  viewerId: string,
  playerId: string,
  limit = PROFILE_MATCHES_SHOWN,
): Promise<PlayerHistory> {
  if (limit <= 0) return { levels: [], matches: [] };
  const mine = await db
    .select({ row: matchResultPlayers, result: matchResults, startsAt: bookings.startsAt, clubName: clubs.name })
    .from(matchResultPlayers)
    .innerJoin(matchResults, eq(matchResults.id, matchResultPlayers.resultId))
    .innerJoin(bookings, eq(bookings.id, matchResults.bookingId))
    .innerJoin(clubs, eq(clubs.id, bookings.clubId))
    .where(and(eq(matchResultPlayers.userId, playerId), confirmed, eq(bookings.status, 'confirmed')));
  mine.sort((first, second) => second.startsAt.getTime() - first.startsAt.getTime());

  const levels = [...mine]
    .reverse()
    .flatMap(({ row, startsAt }) =>
      row.levelAfter === null || row.levelBefore === null
        ? []
        : [{ date: startsAt.toISOString().slice(0, 10), level: row.levelAfter, before: row.levelBefore }],
    )
    .slice(-limit);
  const latest = mine.slice(0, limit);
  if (latest.length === 0) return { levels, matches: [] };

  const others = await db
    .select()
    .from(matchResultPlayers)
    .where(
      and(
        inArray(
          matchResultPlayers.resultId,
          latest.map(({ row }) => row.resultId),
        ),
        isNotNull(matchResultPlayers.userId),
      ),
    );
  const people = await findPlayersFor(
    db,
    viewerId,
    others.flatMap(({ userId }) => (userId && userId !== playerId ? [userId] : [])),
  );
  const named = (resultId: string, wanted: (team: 'a' | 'b') => boolean) =>
    others.flatMap((person) =>
      person.resultId === resultId && person.userId !== playerId && wanted(person.team) && people.has(person.userId!)
        ? [people.get(person.userId!)!]
        : [],
    );
  const matches = latest.map(({ row, result, startsAt, clubName }): HistoryMatch => {
    const isFirst = row.team === 'a';
    return {
      date: startsAt.toISOString().slice(0, 10),
      clubName,
      won: result.winner === row.team,
      isCompetitive: result.isCompetitive,
      sets: result.sets.map((set) => ({
        mine: isFirst ? set.a : set.b,
        theirs: isFirst ? set.b : set.a,
        superTieBreak: set.superTieBreak === true,
      })),
      partners: named(row.resultId, (team) => team === row.team),
      opponents: named(row.resultId, (team) => team !== row.team),
      level:
        row.levelBefore !== null && row.levelAfter !== null ? { before: row.levelBefore, after: row.levelAfter } : null,
    };
  });
  return { levels, matches };
}

/**
 * A club's players by points: 100 for a win and 25 for each set won, in matches played there that
 * counted for the level. Players who chose not to be found are not listed, nor are those who
 * blocked or were blocked by the viewer.
 */
export async function clubRanking(db: Db, viewerId: string, clubId: string, period: RankingPeriod): Promise<ClubRanking> {
  const [club] = await db.select({ id: clubs.id }).from(clubs).where(and(eq(clubs.id, clubId), eq(clubs.status, 'approved')));
  if (!club) throw notFound();
  const since = period === 'month' ? new Date(Date.now() - MONTH_DAYS * DAY_MS) : null;
  const rows = await db
    .select({ row: matchResultPlayers, result: matchResults })
    .from(matchResultPlayers)
    .innerJoin(matchResults, eq(matchResults.id, matchResultPlayers.resultId))
    .innerJoin(bookings, eq(bookings.id, matchResults.bookingId))
    .where(
      and(
        eq(bookings.clubId, clubId),
        eq(bookings.status, 'confirmed'),
        confirmed,
        eq(matchResults.isCompetitive, true),
        isNotNull(matchResultPlayers.userId),
        since ? gte(bookings.startsAt, since) : undefined,
      ),
    );
  const totals = new Map<string, { points: number; played: number; won: number }>();
  for (const { row, result } of rows) {
    const isWin = result.winner === row.team;
    const total = totals.get(row.userId!) ?? { points: 0, played: 0, won: 0 };
    total.played++;
    if (isWin) total.won++;
    total.points += (isWin ? POINTS_PER_WIN : 0) + POINTS_PER_SET * (row.team === 'a' ? result.setsA : result.setsB);
    totals.set(row.userId!, total);
  }
  const ids = [...totals.keys()];
  const people = await findPlayersFor(db, viewerId, ids);
  const hidden = ids.length === 0
    ? []
    : await db
        .select({ userId: playerProfiles.userId })
        .from(playerProfiles)
        .where(and(inArray(playerProfiles.userId, ids), eq(playerProfiles.isSearchable, false)));
  for (const { userId } of hidden) if (userId !== viewerId) people.delete(userId);

  const ranked = [...totals.entries()]
    .flatMap(([id, total]) => {
      const player = people.get(id);
      return player ? [{ player, ...total }] : [];
    })
    .sort((a, b) => b.points - a.points || b.won - a.won || a.played - b.played || a.player.id.localeCompare(b.player.id));
  const entries = ranked.map((entry, index): RankingEntry => ({ rank: index + 1, ...entry }));
  const mine = entries.findIndex((entry) => entry.player.id === viewerId);
  return { period, entries: entries.slice(0, RANKING_SHOWN), me: mine >= RANKING_SHOWN ? entries[mine]! : null };
}
