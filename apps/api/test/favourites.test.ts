import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clubs } from '../src/db/schema.ts';
import { createClub } from './club-helpers.ts';
import { createTestApp, type TestApp } from './helpers.ts';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const names = (response: { json: () => { clubs: { name: string }[] } }) => response.json().clubs.map((club) => club.name);

describe('favourite clubs', () => {
  it('lets a player add and remove a club, twice without harm', async () => {
    const club = await createClub(t);
    const player = await t.register();
    const isFavourite = async () => (await player.send('GET', `/api/clubs/${club.clubId}`)).json().club.isFavourite;

    expect(await isFavourite()).toBe(false);
    expect((await player.send('PUT', `/api/clubs/${club.clubId}/favourite`)).statusCode).toBe(204);
    expect((await player.send('PUT', `/api/clubs/${club.clubId}/favourite`)).statusCode).toBe(204);
    expect(await isFavourite()).toBe(true);
    expect((await player.send('DELETE', `/api/clubs/${club.clubId}/favourite`)).statusCode).toBe(204);
    expect((await player.send('DELETE', `/api/clubs/${club.clubId}/favourite`)).statusCode).toBe(204);
    expect(await isFavourite()).toBe(false);
  });

  it('marks favourites in search and can show only them', async () => {
    const liked = await createClub(t, { county: 'SB' });
    const other = await createClub(t, { county: 'SB' });
    const player = await t.register();
    await player.send('PUT', `/api/clubs/${liked.clubId}/favourite`);

    const all = (await player.send('GET', '/api/clubs?county=SB')).json().clubs;
    expect(all.map((club: { name: string; isFavourite: boolean }) => [club.name, club.isFavourite])).toEqual(
      [[liked.name, true], [other.name, false]].sort(([a], [b]) => String(a).localeCompare(String(b))),
    );
    expect(names(await player.send('GET', '/api/clubs?county=SB&favourites=1'))).toEqual([liked.name]);

    // Someone else's favourites are their own.
    const stranger = await t.register();
    expect(names(await stranger.send('GET', '/api/clubs?county=SB&favourites=1'))).toEqual([]);
    const seen = (await stranger.send('GET', '/api/clubs?county=SB')).json().clubs;
    expect(seen.every((club: { isFavourite: boolean }) => !club.isFavourite)).toBe(true);
  });

  it('is only for players', async () => {
    const club = await createClub(t);
    const visitor = t.client();
    const owner = await t.register({ accountType: 'club' });

    expect((await visitor.send('PUT', `/api/clubs/${club.clubId}/favourite`)).statusCode).toBe(401);
    expect((await owner.send('PUT', `/api/clubs/${club.clubId}/favourite`)).statusCode).toBe(403);
    expect((await visitor.send('GET', '/api/clubs?favourites=1')).statusCode).toBe(401);
    expect((await owner.send('GET', '/api/clubs?favourites=1')).statusCode).toBe(403);
    expect((await visitor.send('GET', `/api/clubs/${club.clubId}`)).json().club.isFavourite).toBe(false);
  });

  it('refuses clubs that are not approved, and hides favourites that stop being approved', async () => {
    const club = await createClub(t, { county: 'VS' });
    const player = await t.register();
    await player.send('PUT', `/api/clubs/${club.clubId}/favourite`);
    await t.db.update(clubs).set({ status: 'suspended' }).where(eq(clubs.id, club.clubId));

    expect(names(await player.send('GET', '/api/clubs?favourites=1&county=VS'))).toEqual([]);
    expect((await player.send('PUT', `/api/clubs/${club.clubId}/favourite`)).statusCode).toBe(404);
    expect((await player.send('PUT', '/api/clubs/no-such-club/favourite')).statusCode).toBe(404);
    // Removing still works, so nothing gets stuck.
    expect((await player.send('DELETE', `/api/clubs/${club.clubId}/favourite`)).statusCode).toBe(204);
  });
});
