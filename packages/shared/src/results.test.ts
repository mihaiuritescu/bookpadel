import { describe, expect, it } from 'vitest';
import { checkScore, type ResultFormat, type SetScore } from './results.ts';

const set = (a: number, b: number, superTieBreak = false): SetScore => ({ a, b, ...(superTieBreak && { superTieBreak }) });
const check = (sets: SetScore[], format: ResultFormat = 'best_of_3') => checkScore({ format, sets });
const codes = (sets: SetScore[], format: ResultFormat = 'best_of_3') => check(sets, format).problems.map(({ set, code }) => `${set}:${code}`);

describe('a padel score', () => {
  it('accepts a match won in two sets, whoever wins', () => {
    expect(check([set(6, 3), set(6, 4)])).toMatchObject({ isValid: true, winner: 'a', setsA: 2, setsB: 0 });
    expect(check([set(2, 6), set(5, 7)])).toMatchObject({ isValid: true, winner: 'b', setsA: 0, setsB: 2 });
    expect(check([set(7, 6), set(6, 0)]).isValid).toBe(true);
  });

  it('accepts a third set, played in full or as a super tie-break', () => {
    expect(check([set(6, 3), set(4, 6), set(6, 2)])).toMatchObject({ isValid: true, winner: 'a', setsA: 2, setsB: 1 });
    expect(check([set(6, 3), set(4, 6), set(10, 8, true)])).toMatchObject({ isValid: true, winner: 'a' });
    expect(check([set(6, 3), set(4, 6), set(8, 10, true)])).toMatchObject({ isValid: true, winner: 'b' });
    expect(check([set(6, 3), set(4, 6), set(11, 9, true)]).isValid).toBe(true);
  });

  it('accepts one set when that is what was played', () => {
    expect(check([set(6, 4)], 'one_set')).toMatchObject({ isValid: true, winner: 'a', setsA: 1 });
    expect(check([set(6, 7)], 'one_set')).toMatchObject({ isValid: true, winner: 'b' });
  });

  it('refuses sets that cannot end like that', () => {
    for (const bad of [set(6, 5), set(5, 5), set(6, 6), set(0, 0)]) {
      expect(codes([bad], 'one_set')).toEqual(['1:set_unfinished']);
    }
    for (const bad of [set(7, 4), set(8, 6), set(7, 7), set(9, 7), set(7, 0), set(6, 8)]) {
      expect(codes([bad], 'one_set')).toEqual(['1:set_invalid']);
    }
  });

  it('refuses a tie-break that is not over', () => {
    for (const bad of [set(10, 9, true), set(12, 9, true), set(9, 7, true), set(10, 10, true), set(13, 10, true)]) {
      expect(codes([set(6, 3), set(4, 6), bad])).toEqual(['3:super_tie_break_invalid']);
    }
  });

  it('allows a super tie-break only to decide', () => {
    expect(codes([set(10, 5, true)], 'one_set')).toEqual(['1:super_tie_break_not_decider']);
    expect(codes([set(6, 3), set(10, 5, true)])).toEqual(['2:super_tie_break_not_decider']);
    expect(codes([set(6, 3), set(6, 2), set(10, 5, true)])).toContain('3:super_tie_break_not_decider');
  });

  it('refuses a match that is not over, or went on after it was', () => {
    expect(codes([set(6, 3)])).toEqual(['0:match_not_finished']);
    expect(codes([set(6, 3), set(3, 6)])).toEqual(['0:match_not_finished']);
    expect(codes([set(6, 3), set(6, 4), set(6, 1)])).toEqual(['3:match_already_decided']);
    expect(codes([set(6, 3), set(6, 4), set(6, 1), set(6, 1)])).toEqual(['0:too_many_sets']);
    expect(codes([set(6, 3), set(6, 4)], 'one_set')).toEqual(['0:too_many_sets']);
    expect(codes([])).toEqual(['0:no_sets']);
  });

  it('names every wrong set, and has no winner then', () => {
    const result = check([set(6, 8), set(6, 6), set(0, 0)]);
    expect(result.isValid).toBe(false);
    expect(result.winner).toBeNull();
    expect(result.problems.map(({ set }) => set)).toEqual([1, 2, 3]);
  });
});
