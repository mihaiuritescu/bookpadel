import { describe, expect, it } from 'vitest';
import { expectedWin, guessLevel, rate, reliabilityLabel, scoreOf, type PlayerState } from '../src/modules/results/rating.ts';

const state = (level: number, reliability = 0): PlayerState => ({ level, reliability });
const sets = (...games: [number, number][]) => games.map(([a, b]) => ({ a, b }));
const match = (winner: 'a' | 'b', score = sets([6, 3], [6, 4])) => ({ teamA: ['a1', 'a2'], teamB: ['b1', 'b2'], winner, sets: score });
const all = (level: number, reliability = 0) => new Map(['a1', 'a2', 'b1', 'b2'].map((id) => [id, state(level, reliability)]));

describe('the rating engine', () => {
  it('expects an even match between equals, and the stronger team to win more often', () => {
    expect(expectedWin(4, 4)).toBe(0.5);
    expect(expectedWin(5, 4)).toBeGreaterThan(0.5);
    expect(expectedWin(4, 5)).toBeLessThan(0.5);
    expect(expectedWin(5.1, 4)).toBeCloseTo(0.75, 1);
  });

  it('moves winners up and losers down, by the same amount between equals', () => {
    const result = rate(all(4), match('a'));
    expect(result.get('a1')!.after.level).toBeGreaterThan(4);
    expect(result.get('b1')!.after.level).toBeLessThan(4);
    expect(result.get('a1')!.after.level - 4).toBeCloseTo(4 - result.get('b1')!.after.level, 2);
  });

  it('moves a favourite who wins less than an underdog who wins', () => {
    const favourites = new Map([...all(4), ['a1', state(5)], ['a2', state(5)]]);
    const gain = (map: Map<string, PlayerState>, winner: 'a' | 'b') => rate(map, match(winner)).get(winner === 'a' ? 'a1' : 'b1')!;
    const favouriteWins = gain(favourites, 'a');
    const underdogWins = gain(favourites, 'b');
    expect(favouriteWins.after.level - favouriteWins.before.level).toBeLessThan(underdogWins.after.level - underdogWins.before.level);
  });

  it('gives a one-sided win more than a close one', () => {
    expect(scoreOf(match('a', sets([6, 0], [6, 0])))).toBeGreaterThan(scoreOf(match('a', sets([7, 6], [7, 6]))));
  });

  it('moves a new player more than a settled one, and settles with every match', () => {
    const fresh = rate(all(4, 0), match('a'));
    const settled = rate(all(4, 1), match('a'));
    expect(fresh.get('a1')!.after.level - 4).toBeGreaterThan(settled.get('a1')!.after.level - 4);
    expect(fresh.get('a1')!.after.reliability).toBeGreaterThan(0);
    expect(settled.get('a1')!.after.reliability).toBe(1);
  });

  it('stays between 1 and 7', () => {
    expect(rate(all(7, 0), match('a')).get('a1')!.after.level).toBeLessThanOrEqual(7);
    expect(rate(all(1, 0), match('b')).get('a1')!.after.level).toBeGreaterThanOrEqual(1);
  });

  it('guesses a missing level from the others, or the middle', () => {
    expect(guessLevel([3, 4, 5])).toBe(4);
    expect(guessLevel([])).toBe(4);
  });

  it('names how sure it is', () => {
    expect([0, 0.5, 0.9].map(reliabilityLabel)).toEqual(['low', 'medium', 'high']);
  });
});
