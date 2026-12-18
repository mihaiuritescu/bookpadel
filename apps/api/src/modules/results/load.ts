import {
  matchCapacity,
  RESULT_CHANGE_DAYS,
  RESULT_ENTRY_DAYS,
  type MatchResult,
  type MatchResultChange,
  type ResultChangeRecord,
  type ResultPlayer,
} from '@bookpadel/shared';
import { asc, eq, inArray } from 'drizzle-orm';
import type { Db, Transaction } from '../../db/client.ts';
import { bookingPlayers, matchResultPlayers, matchResults, playerProfiles, users } from '../../db/schema.ts';
import { toPlayerSummary } from '../social/players.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Results of these matches as someone who is in them sees them. */
export async function loadResults(db: Db | Transaction, viewerId: string, bookingIds: string[]): Promise<Map<string, MatchResult>> {
  const found = new Map<string, MatchResult>();
  if (bookingIds.length === 0) return found;
  const results = await db.select().from(matchResults).where(inArray(matchResults.bookingId, bookingIds));
  if (results.length === 0) return found;
  const rows = await db
    .select({ row: matchResultPlayers, entry: bookingPlayers, user: users, profile: playerProfiles })
    .from(matchResultPlayers)
    .innerJoin(bookingPlayers, eq(bookingPlayers.id, matchResultPlayers.entryId))
    .leftJoin(users, eq(users.id, matchResultPlayers.userId))
    .leftJoin(playerProfiles, eq(playerProfiles.userId, matchResultPlayers.userId))
    .where(
      inArray(
        matchResultPlayers.resultId,
        results.map((result) => result.id),
      ),
    )
    .orderBy(asc(bookingPlayers.createdAt), asc(bookingPlayers.id));
  for (const result of results) {
    const mine = rows.filter(({ row }) => row.resultId === result.id);
    const team = (which: 'a' | 'b'): ResultPlayer[] =>
      mine
        .filter(({ row }) => row.team === which)
        .map(({ entry, user, profile }) => ({
          id: entry.id,
          player: user && toPlayerSummary(user, profile),
          guestName: entry.guestName,
        }));
    const myRow = mine.find(({ row }) => row.userId === viewerId)?.row;
    const myTeam = myRow?.team;
    const places = (ids: string[]): ResultPlayer[] =>
      ids.flatMap((id) => {
        const found = mine.find(({ entry }) => entry.id === id);
        return found ? [{ id, player: found.user && toPlayerSummary(found.user, found.profile), guestName: found.entry.guestName }] : [];
      });
    const change = result.change && isChangeLive(result.change, new Date()) ? result.change : null;
    const submitterTeam = mine.find(({ row }) => row.userId === result.submittedBy)?.row.team;
    found.set(result.bookingId, {
      status: result.status,
      format: result.format,
      sets: result.sets,
      winner: result.winner,
      setsA: result.setsA,
      setsB: result.setsB,
      isCompetitive: result.isCompetitive,
      teamA: team('a'),
      teamB: team('b'),
      submittedBy: result.submittedBy,
      submittedAt: result.submittedAt.toISOString(),
      confirmsAt: result.status === 'pending' ? result.confirmsAt.toISOString() : null,
      canAnswer: result.status === 'pending' && myTeam !== undefined && submitterTeam !== undefined && myTeam !== submitterTeam,
      change: change && toChange(change, viewerId, places),
      changedAt: result.changedAt?.toISOString() ?? null,
      myLevel: myRow?.levelBefore != null && myRow.levelAfter != null ? { before: myRow.levelBefore, after: myRow.levelAfter } : null,
    });
  }
  return found;
}

/** The result of a match can be entered from its end until a week later. */
export function isResultWindowOpen(endsAt: Date, now: Date): boolean {
  return endsAt <= now && now.getTime() <= endsAt.getTime() + RESULT_ENTRY_DAYS * DAY_MS;
}

/** Everyone in the match needs a place: the result says who played with whom. */
export const isFull = (courtType: Parameters<typeof matchCapacity>[0], joined: number) => joined === matchCapacity(courtType);

/** A correction that nobody answered in time is as if it was never made. */
export const isChangeLive = (change: ResultChangeRecord, now: Date) => new Date(change.expiresAt) > now;

function toChange(change: ResultChangeRecord, viewerId: string, places: (ids: string[]) => ResultPlayer[]): MatchResultChange {
  const teamA = places(change.teamA);
  const teamB = places(change.teamB);
  const mineIsA = teamA.some((place) => place.player?.id === viewerId);
  const mineIsB = teamB.some((place) => place.player?.id === viewerId);
  const proposerIsA = teamA.some((place) => place.player?.id === change.submittedBy);
  return {
    format: change.format,
    sets: change.sets,
    winner: change.winner,
    setsA: change.setsA,
    setsB: change.setsB,
    isCompetitive: change.isCompetitive,
    teamA,
    teamB,
    submittedBy: change.submittedBy,
    submittedAt: change.submittedAt,
    expiresAt: change.expiresAt,
    canAnswer: (mineIsA || mineIsB) && mineIsA !== proposerIsA,
    canWithdraw: change.submittedBy === viewerId,
  };
}

/** A result that counts can be corrected for a week after the match, as long as it can be entered. */
export function isChangeWindowOpen(endsAt: Date, now: Date): boolean {
  return endsAt <= now && now.getTime() <= endsAt.getTime() + RESULT_CHANGE_DAYS * 24 * 60 * 60 * 1000;
}
