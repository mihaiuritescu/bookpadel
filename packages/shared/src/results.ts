import { z } from 'zod';
import type { PlayerSummary } from './social.ts';

/** One full set, or the best of three sets with a super tie-break to 10 allowed to decide. */
export const RESULT_FORMATS = ['best_of_3', 'one_set'] as const;
export type ResultFormat = (typeof RESULT_FORMATS)[number];

/** A result can be entered from the end of the match until then. */
export const RESULT_ENTRY_DAYS = 7;
/** An opponent who does not answer has accepted after this long. */
export const RESULT_AUTO_CONFIRM_HOURS = 24;
/** A result that counts can be corrected for this long after the match. */
export const RESULT_CHANGE_DAYS = 7;
/** A correction nobody answers is dropped after this long, and the result stays as it was. */
export const RESULT_CHANGE_ANSWER_DAYS = 1;

/** Games, or points in a super tie-break. */
export interface SetScore {
  a: number;
  b: number;
  /** Only the deciding set of a best of three: points to 10, two ahead. */
  superTieBreak?: boolean;
}

export type ResultTeam = 'a' | 'b';
export const RESULT_STATUSES = ['pending', 'confirmed', 'rejected'] as const;
export type ResultStatus = (typeof RESULT_STATUSES)[number];

export const SCORE_PROBLEMS = [
  'no_sets',
  'too_many_sets',
  'set_invalid',
  'set_unfinished',
  'match_not_finished',
  'match_already_decided',
  'super_tie_break_not_decider',
  'super_tie_break_invalid',
] as const;
export type ScoreProblemCode = (typeof SCORE_PROBLEMS)[number];

export interface ScoreProblem {
  /** 1 for the first set; 0 for the match as a whole. */
  set: number;
  code: ScoreProblemCode;
}

export interface ScoreCheck {
  isValid: boolean;
  /** Null unless the score is valid. */
  winner: ResultTeam | null;
  setsA: number;
  setsB: number;
  problems: ScoreProblem[];
}

const GAMES_MAX = 20;

export const setScoreSchema = z.object({
  a: z.number().int().min(0).max(GAMES_MAX),
  b: z.number().int().min(0).max(GAMES_MAX),
  superTieBreak: z.boolean().optional(),
});

export const scoreSchema = z.object({
  format: z.enum(RESULT_FORMATS),
  sets: z.array(setScoreSchema).max(5),
});
export type ScoreInput = z.infer<typeof scoreSchema>;

/** The winner of a set that was played to the end by the rules of padel, or why it was not. */
function checkSet(set: SetScore, number: number): { winner: ResultTeam | null; problem: ScoreProblem | null } {
  const [high, low] = set.a >= set.b ? [set.a, set.b] : [set.b, set.a];
  const winner: ResultTeam = set.a > set.b ? 'a' : 'b';
  if (set.superTieBreak) {
    const isOver = high >= 10 && high - low >= 2 && (high === 10 || high - low === 2);
    return isOver ? { winner, problem: null } : { winner: null, problem: { set: number, code: 'super_tie_break_invalid' } };
  }
  if (high === 6 && low <= 4) return { winner, problem: null };
  if (high === 7 && (low === 5 || low === 6)) return { winner, problem: null };
  // Not over yet, as opposed to impossible.
  const isUnfinished = (high <= 5 && low <= 5) || (high === 6 && low === 5) || (high === 6 && low === 6);
  return { winner: null, problem: { set: number, code: isUnfinished ? 'set_unfinished' : 'set_invalid' } };
}

/**
 * Says whether a score can be a finished padel match, and who won. Used by the API for every
 * result, by the endpoint that only checks, and by the form in the browser.
 */
export function checkScore({ format, sets }: ScoreInput): ScoreCheck {
  const problems: ScoreProblem[] = [];
  let setsA = 0;
  let setsB = 0;
  const fail = (): ScoreCheck => ({ isValid: false, winner: null, setsA, setsB, problems });
  if (sets.length === 0) {
    problems.push({ set: 0, code: 'no_sets' });
    return fail();
  }
  const most = format === 'one_set' ? 1 : 3;
  if (sets.length > most) {
    problems.push({ set: 0, code: 'too_many_sets' });
    return fail();
  }
  for (const [index, set] of sets.entries()) {
    const number = index + 1;
    const isDecider = format === 'best_of_3' && number === 3 && setsA === 1 && setsB === 1;
    if (set.superTieBreak && !isDecider) {
      problems.push({ set: number, code: 'super_tie_break_not_decider' });
      continue;
    }
    // A set after the match was decided.
    if (format === 'best_of_3' && (setsA === 2 || setsB === 2)) {
      problems.push({ set: number, code: 'match_already_decided' });
      continue;
    }
    const { winner, problem } = checkSet(set, number);
    if (problem) problems.push(problem);
    if (winner === 'a') setsA++;
    if (winner === 'b') setsB++;
  }
  if (problems.length > 0) return fail();
  const needed = format === 'one_set' ? 1 : 2;
  if (setsA < needed && setsB < needed) {
    problems.push({ set: 0, code: 'match_not_finished' });
    return fail();
  }
  return { isValid: true, winner: setsA > setsB ? 'a' : 'b', setsA, setsB, problems };
}

// ---- Entering and answering

export const resultInputSchema = scoreSchema.extend({
  /** The ids of the places in the match, as `MatchPlayer.id`: who played together. */
  teamA: z.array(z.string().max(36)).min(1).max(4),
  teamB: z.array(z.string().max(36)).min(1).max(4),
  /** Only a match of players with accounts, who can all say that the score is true, changes levels and rankings. */
  isCompetitive: z.boolean(),
});
export type ResultInput = z.infer<typeof resultInputSchema>;

export const resultAnswerSchema = z.object({ accept: z.boolean() });

export interface ResultPlayer {
  /** The place in the match. */
  id: string;
  /** Null for a guest. */
  player: PlayerSummary | null;
  guestName: string | null;
}

/** What is stored for a correction that waits for an answer. Times are ISO text. */
export interface ResultChangeRecord {
  submittedBy: string;
  submittedAt: string;
  expiresAt: string;
  format: ResultFormat;
  sets: SetScore[];
  winner: ResultTeam;
  setsA: number;
  setsB: number;
  isCompetitive: boolean;
  /** The places in the match. */
  teamA: string[];
  teamB: string[];
}

/** A correction of a result that counts. The result stays as it is until the other team says yes. */
export interface MatchResultChange {
  format: ResultFormat;
  sets: SetScore[];
  winner: ResultTeam;
  setsA: number;
  setsB: number;
  isCompetitive: boolean;
  teamA: ResultPlayer[];
  teamB: ResultPlayer[];
  submittedBy: string;
  submittedAt: string;
  expiresAt: string;
  /** I am on the other team than who proposed it. */
  canAnswer: boolean;
  /** I proposed it. */
  canWithdraw: boolean;
}

export interface MatchResult {
  status: ResultStatus;
  format: ResultFormat;
  sets: SetScore[];
  winner: ResultTeam;
  setsA: number;
  setsB: number;
  isCompetitive: boolean;
  teamA: ResultPlayer[];
  teamB: ResultPlayer[];
  /** The player who entered it. */
  submittedBy: string;
  submittedAt: string;
  /** While it is waiting: when it counts without an answer. */
  confirmsAt: string | null;
  /** I am on the other team than who entered it, and it waits for an answer. */
  canAnswer: boolean;
  /** A correction that waits for the other team. */
  change: MatchResultChange | null;
  /** When the last correction was accepted. */
  changedAt: string | null;
  /** What this match did to my level; only once it is worked out, and only for competitive matches. */
  myLevel: { before: number; after: number } | null;
}

// ---- Statistics and the club ranking

export interface LevelPoint {
  /** The day of the match, `YYYY-MM-DD`. */
  date: string;
  /** The level after the match. */
  level: number;
  /** The level before it, so that the change is known even for the first point. */
  before: number;
}

export interface PlayerStats {
  played: number;
  won: number;
  lost: number;
  /** Whole percent; null before the first match. */
  winRate: number | null;
  setsWon: number;
  setsLost: number;
  competitivePlayed: number;
  competitiveWon: number;
  /** The latest first. */
  form: ('won' | 'lost')[];
  /** Positive: wins in a row. Negative: losses in a row. */
  streak: number;
  partners: StatsCompanion[];
  rivals: StatsCompanion[];
  /** The level after each of the last competitive matches, the oldest first. */
  levels: LevelPoint[];
}

export interface StatsCompanion {
  player: PlayerSummary;
  played: number;
  /** For a partner: together. For a rival: me against them. */
  won: number;
}

export const RANKING_PERIODS = ['month', 'all'] as const;
export type RankingPeriod = (typeof RANKING_PERIODS)[number];
export const rankingSchema = z.object({ period: z.enum(RANKING_PERIODS).default('month') });

/** For a win, and for every set won. */
export const POINTS_PER_WIN = 100;
export const POINTS_PER_SET = 25;
export const RANKING_SHOWN = 20;

/**
 * How many of a player's latest matches (and level changes) other players see on their profile.
 * Change it to show more; 0 shows nothing at all.
 */
export const PROFILE_MATCHES_SHOWN = 5;

/** One confirmed match in someone's history, from that player's side. */
export interface HistoryMatch {
  /** The day of the match, `YYYY-MM-DD`. */
  date: string;
  clubName: string;
  won: boolean;
  isCompetitive: boolean;
  /** Games of the player's team first. */
  sets: { mine: number; theirs: number; superTieBreak: boolean }[];
  /** People the viewer may see; guests and players who cannot be found are left out. */
  partners: PlayerSummary[];
  opponents: PlayerSummary[];
  /** What the match did to the level; competitive matches only. */
  level: { before: number; after: number } | null;
}

/** What other players see of someone's play. */
export interface PlayerHistory {
  levels: LevelPoint[];
  matches: HistoryMatch[];
}

export interface RankingEntry {
  rank: number;
  player: PlayerSummary;
  points: number;
  played: number;
  won: number;
}

export interface ClubRanking {
  period: RankingPeriod;
  entries: RankingEntry[];
  /** Where I stand, when I am not among those shown. */
  me: RankingEntry | null;
}
