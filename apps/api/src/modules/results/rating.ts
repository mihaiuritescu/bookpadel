import { LEVEL_MAX, LEVEL_MIN, type ResultTeam, type SetScore } from '@bookpadel/shared';

/*
 * How a competitive match moves levels. Elo on the average level of each team, with one more thing
 * borrowed from tennis' UTR: the games count, not only who won. And one from Playtomic: a player
 * the app is not sure about yet moves more. Every number here can be tuned in one place.
 */

/** How far apart two levels are for the stronger team to win three times in four. */
export const LEVEL_GAP_FOR_THREE_IN_FOUR = 1.1;
/** Of what a match shows, this much is who won, the rest how many games each team won. */
const WIN_WEIGHT = 0.6;
/** The most a level moves for a result that is as far from expected as possible: a new player, then a settled one. */
export const MOVE_NEW = 0.4;
export const MOVE_SETTLED = 0.08;
/** A match makes a player surer of their level by this much, and by more against surer opponents. */
const RELIABILITY_PER_MATCH = 0.08;
const RELIABILITY_FROM_OPPONENTS = 0.04;
/** Where a player starts who declared nothing and has nobody to be compared with. */
export const MIDDLE_LEVEL = (LEVEL_MIN + LEVEL_MAX) / 2;

export interface PlayerState {
  level: number;
  /** 0 (nothing known) to 1 (settled). */
  reliability: number;
}

export interface RatedMatch {
  teamA: string[];
  teamB: string[];
  winner: ResultTeam;
  sets: SetScore[];
}

export interface Rated {
  before: PlayerState;
  after: PlayerState;
}

const round = (value: number) => Math.round(value * 100) / 100;
const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const clamp = (level: number) => Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, level));

/** The chance that the first team wins, from the average levels. */
export function expectedWin(levelA: number, levelB: number): number {
  const scale = LEVEL_GAP_FOR_THREE_IN_FOUR / Math.log10(3);
  return 1 / (1 + 10 ** (-(levelA - levelB) / scale));
}

/** What the first team "scored": 1 for a win in every game, 0 for a loss in every game. */
export function scoreOf(match: RatedMatch): number {
  let gamesA = 0;
  let gamesB = 0;
  for (const set of match.sets) {
    // A super tie-break is one game, not ten points.
    if (set.superTieBreak) {
      if (set.a > set.b) gamesA++;
      else gamesB++;
      continue;
    }
    gamesA += set.a;
    gamesB += set.b;
  }
  const share = gamesA + gamesB === 0 ? 0.5 : gamesA / (gamesA + gamesB);
  return WIN_WEIGHT * (match.winner === 'a' ? 1 : 0) + (1 - WIN_WEIGHT) * share;
}

/** The most this player's level moves: more the less sure the app is of it. */
export const moveOf = (reliability: number) => MOVE_NEW - (MOVE_NEW - MOVE_SETTLED) * reliability;

/**
 * The levels after a match, for everyone in it. Players need a state: the caller gives a starting
 * one to anyone who has none yet.
 */
export function rate(states: ReadonlyMap<string, PlayerState>, match: RatedMatch): Map<string, Rated> {
  const of = (id: string) => states.get(id)!;
  const levelA = average(match.teamA.map((id) => of(id).level));
  const levelB = average(match.teamB.map((id) => of(id).level));
  const scoreA = scoreOf(match);
  const expectedA = expectedWin(levelA, levelB);
  const result = new Map<string, Rated>();
  for (const [team, opponents, surprise] of [
    [match.teamA, match.teamB, scoreA - expectedA],
    [match.teamB, match.teamA, expectedA - scoreA],
  ] as const) {
    const opposing = average(opponents.map((id) => of(id).reliability));
    for (const id of team) {
      const before = of(id);
      result.set(id, {
        before,
        after: {
          level: round(clamp(before.level + moveOf(before.reliability) * surprise)),
          reliability: round(Math.min(1, before.reliability + RELIABILITY_PER_MATCH + RELIABILITY_FROM_OPPONENTS * opposing)),
        },
      });
    }
  }
  return result;
}

/** For someone with no level yet: that of the others in the match, so the first match asks little of the guess. */
export function guessLevel(others: number[]): number {
  return round(others.length > 0 ? average(others) : MIDDLE_LEVEL);
}

export type Reliability = 'low' | 'medium' | 'high';
export const reliabilityLabel = (value: number): Reliability => (value < 0.34 ? 'low' : value < 0.67 ? 'medium' : 'high');
