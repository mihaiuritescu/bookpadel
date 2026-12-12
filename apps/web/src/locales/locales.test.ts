import { AMENITIES, CLUB_STATUSES, ERROR_CODES } from '@bookpadel/shared';
import { describe, expect, it } from 'vitest';
import { en } from './en.ts';
import { ro } from './ro.ts';

describe.each([
  ['ro', ro],
  ['en', en],
])('%s', (_name, messages) => {
  it('explains every error the API can return', () => {
    expect(Object.keys(messages.errors)).toEqual(expect.arrayContaining([...ERROR_CODES]));
  });

  it('names every facility and club status', () => {
    expect(Object.keys(messages.amenities)).toEqual([...AMENITIES]);
    expect(Object.keys(messages.clubStatus)).toEqual([...CLUB_STATUSES]);
  });
});

it('uses the Romanian letters ș and ț with a comma, not the Turkish ones', () => {
  expect(JSON.stringify(ro)).not.toMatch(/[şţŞŢ]/);
});
