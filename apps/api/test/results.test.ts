import type { ClubRanking, Match, PlayerStats } from '@bookpadel/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookings, matchResults, playerProfiles } from '../src/db/schema.ts';
import { at, createClub } from './club-helpers.ts';
import { downloadFiles } from './export-helpers.ts';
import { createTestApp, PASSWORD, type TestApp } from './helpers.ts';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const MINUTE_MS = 60_000;
const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE_MS);
const idle = () => t.app.background.idle();
let counter = 0;
const letters = () => [...String(++counter).padStart(4, '0')].map((digit) => 'bcdfghjklm'[Number(digit)]).join('');

type Player = Awaited<ReturnType<typeof newPlayer>>;
type Club = Awaited<ReturnType<typeof createClub>>;
async function newPlayer(level = 3) {
  const [firstName, lastName] = [`Rz${letters()}`, `Kp${letters()}`];
  const player = await t.register({ firstName, lastName });
  await player.send('PATCH', '/api/me', { level });
  return { ...player, firstName, lastName, id: (await player.user()).id as string };
}
const code = (response: { json(): { error: { code: string } } }) => response.json().error.code;
const notes = async (player: Player) => {
  await idle();
  return (await player.send('GET', '/api/inbox/notifications')).json().notifications.map((n: { type: string }) => n.type);
};

/** Each club has one court, so every match there gets its own two hours. */
const hours = new Map<string, number>();
function nextHour(club: Club): number {
  const hour = hours.get(club.clubId) ?? 8;
  hours.set(club.clubId, hour + 2);
  return hour;
}

/** Four players, a match that ended half an hour ago. The first two play together against the others. */
async function played(options: { club?: Club; guests?: number; minutesAgo?: number; people?: Player[] } = {}) {
  const club = options.club ?? (await createClub(t));
  const people = options.people ?? [await newPlayer(), await newPlayer(), await newPlayer(), await newPlayer()];
  const [organiser, ...rest] = people as [Player, Player, Player, Player];
  const guests = options.guests ?? 0;
  const booking = (await organiser.send('POST', '/api/bookings', at(club.courtId, nextHour(club)))).json().booking as Match;
  const invited = rest.slice(0, 3 - guests);
  await organiser.send('POST', `/api/matches/${booking.id}/invites`, { userIds: invited.map((player) => player.id) });
  for (const player of invited) await player.send('POST', `/api/matches/${booking.id}/respond`, { accept: true });
  for (let index = 0; index < guests; index++) await organiser.send('POST', `/api/matches/${booking.id}/guests`, { name: `Oaspete ${'abcd'[index]}` });
  const end = options.minutesAgo ?? 30;
  await t.db.update(bookings).set({ startsAt: ago(end + 90), endsAt: ago(end) }).where(eq(bookings.id, booking.id));
  const match = await view(organiser, booking.id);
  const places = match.players.map((place) => place.id);
  return {
    club,
    id: booking.id,
    players: people.slice(0, 4 - guests) as Player[],
    organiser,
    rest,
    places,
    teams: { teamA: [places[0]!, places[1]!], teamB: [places[2]!, places[3]!] },
  };
}
const view = async (player: Player, id: string) => (await player.send('GET', `/api/bookings/${id}`)).json().booking as Match;
const sets = [{ a: 6, b: 3 }, { a: 6, b: 4 }];
const input = (teams: { teamA: string[]; teamB: string[] }, extra: Record<string, unknown> = {}) => ({
  format: 'best_of_3',
  sets,
  isCompetitive: true,
  ...teams,
  ...extra,
});
const enter = (player: Player, id: string, body: object) => player.send('POST', `/api/matches/${id}/result`, body);
const answer = (player: Player, id: string, accept: boolean) => player.send('POST', `/api/matches/${id}/result/answer`, { accept });
/** Entered by the first, said true by the third. */
async function confirmedMatch(options: { club?: Club; sets?: unknown; isCompetitive?: boolean; ageDays?: number } = {}) {
  const match = await played(options);
  const [first, , third] = match.players as [Player, Player, Player];
  const body = input(match.teams, { ...(options.sets ? { sets: options.sets } : {}), isCompetitive: options.isCompetitive ?? true });
  expect((await enter(first, match.id, body)).statusCode).toBe(200);
  expect((await answer(third, match.id, true)).statusCode).toBe(200);
  // Played long ago: a result can only be entered for a week, but it counts for as long as it is true.
  if (options.ageDays) {
    const end = ago(options.ageDays * 24 * 60);
    await t.db.update(bookings).set({ startsAt: new Date(end.getTime() - 90 * MINUTE_MS), endsAt: end }).where(eq(bookings.id, match.id));
  }
  return match;
}

describe('the score check', () => {
  const check = (player: { send: Player['send'] }, body: object) => player.send('POST', '/api/matches/score/validate', body);

  it('says who won, or what is wrong, without saving anything', async () => {
    const player = await newPlayer();
    const before = (await t.db.select().from(matchResults)).length;
    const good = await check(player, { format: 'best_of_3', sets: [{ a: 4, b: 6 }, { a: 7, b: 5 }, { a: 8, b: 10, superTieBreak: true }] });
    expect(good.statusCode).toBe(200);
    expect(good.json()).toMatchObject({ isValid: true, winner: 'b', setsA: 1, setsB: 2, problems: [] });
    const bad = (await check(player, { format: 'best_of_3', sets: [{ a: 6, b: 5 }, { a: 6, b: 4 }] })).json();
    expect(bad).toMatchObject({ isValid: false, winner: null });
    expect(bad.problems).toEqual([{ set: 1, code: 'set_unfinished' }]);
    expect((await check(player, { format: 'one_set', sets: [{ a: 6, b: 4 }, { a: 6, b: 4 }] })).json().problems).toEqual([
      { set: 0, code: 'too_many_sets' },
    ]);
    expect((await t.db.select().from(matchResults)).length).toBe(before);
  });

  it('refuses malformed input and anyone who is not a player', async () => {
    const player = await newPlayer();
    expect((await check(player, { format: 'best_of_9', sets: [] })).statusCode).toBe(400);
    expect((await check(player, { format: 'one_set', sets: [{ a: -1, b: 4 }] })).statusCode).toBe(400);
    expect((await check(player, { format: 'one_set', sets: [{ a: 6.5, b: 4 }] })).statusCode).toBe(400);
    expect((await check(t.client(), { format: 'one_set', sets: [{ a: 6, b: 4 }] })).statusCode).toBe(401);
    expect((await check(await createClub(t), { format: 'one_set', sets: [{ a: 6, b: 4 }] })).statusCode).toBe(403);
  });
});

describe('entering a result', () => {
  it('waits for the end of the match, and stops a week after it', async () => {
    const match = await played({ minutesAgo: -30 });
    expect(code(await enter(match.organiser, match.id, input(match.teams)))).toBe('result_too_early');
    expect((await view(match.organiser, match.id)).canEnterResult).toBe(false);

    const late = await played({ minutesAgo: 8 * 24 * 60 });
    expect(code(await enter(late.organiser, late.id, input(late.teams)))).toBe('result_too_late');
    expect((await view(late.organiser, late.id)).canEnterResult).toBe(false);
    const edge = await played({ minutesAgo: 6 * 24 * 60 });
    expect((await view(edge.organiser, edge.id)).canEnterResult).toBe(true);
  });

  it('is for the people who played, and only when all the places are taken', async () => {
    const match = await played();
    const outsider = await newPlayer();
    expect((await enter(outsider, match.id, input(match.teams))).statusCode).toBe(404);
    expect((await outsider.send('POST', `/api/matches/${match.id}/result/answer`, { accept: true })).statusCode).toBe(404);

    const alone = await newPlayer();
    const other = await newPlayer();
    const booking = (await alone.send('POST', '/api/bookings', at((await createClub(t)).courtId, 18))).json().booking as Match;
    await alone.send('POST', `/api/matches/${booking.id}/invites`, { userIds: [other.id] });
    await other.send('POST', `/api/matches/${booking.id}/respond`, { accept: true });
    await t.db.update(bookings).set({ startsAt: ago(120), endsAt: ago(30) }).where(eq(bookings.id, booking.id));
    const mine = await view(alone, booking.id);
    expect(mine.canEnterResult).toBe(false);
    const [one, two] = mine.players.map((place) => place.id) as [string, string];
    expect(code(await enter(alone, booking.id, input({ teamA: [one], teamB: [two] })))).toBe('result_teams_invalid');
  });

  it('needs teams that are exactly the four players, two against two', async () => {
    const match = await played();
    const [a, b, c, d] = match.places as [string, string, string, string];
    const [first] = match.players as [Player];
    for (const teams of [
      { teamA: [a, b, c], teamB: [d] },
      { teamA: [a, b], teamB: [c, c] },
      { teamA: [a, b], teamB: [b, c] },
      { teamA: [a, b], teamB: [c, 'not-a-place'] },
      { teamA: [a], teamB: [c, d] },
    ]) {
      expect(code(await enter(first, match.id, input(teams)))).toBe('result_teams_invalid');
    }
    expect((await t.db.select().from(matchResults).where(eq(matchResults.bookingId, match.id))).length).toBe(0);
  });

  it('refuses a score that cannot be, with the same rule as the check', async () => {
    const match = await played();
    for (const bad of [[{ a: 6, b: 5 }, { a: 6, b: 4 }], [{ a: 6, b: 3 }], [{ a: 6, b: 3 }, { a: 6, b: 4 }, { a: 6, b: 0 }]]) {
      expect(code(await enter(match.organiser, match.id, input(match.teams, { sets: bad })))).toBe('result_score_invalid');
    }
  });

  it('does not count for the level when a guest played, but may stand as friendly', async () => {
    const match = await played({ guests: 1 });
    expect(match.players).toHaveLength(3);
    expect(code(await enter(match.organiser, match.id, input(match.teams, { isCompetitive: true })))).toBe('result_guests_competitive');
    expect((await enter(match.organiser, match.id, input(match.teams, { isCompetitive: false }))).statusCode).toBe(200);
  });

  it('counts at once when the other team is only guests, and waits for an answer when it is not', async () => {
    const onlyGuests = await played({ guests: 2 });
    // The places are: the organiser, the invited player, and the two guests.
    const [organiser] = onlyGuests.players as [Player];
    const [p0, p1, g0, g1] = onlyGuests.places as [string, string, string, string];
    const atOnce = (await enter(organiser, onlyGuests.id, input({ teamA: [p0, p1], teamB: [g0, g1] }, { isCompetitive: false }))).json().booking as Match;
    expect(atOnce.result).toMatchObject({ status: 'confirmed', canAnswer: false });

    const mixed = await played({ guests: 2 });
    const [m0, m1, h0, h1] = mixed.places as [string, string, string, string];
    const waiting = (await enter(mixed.organiser, mixed.id, input({ teamA: [m0, h0], teamB: [m1, h1] }, { isCompetitive: false }))).json().booking as Match;
    expect(waiting.result?.status).toBe('pending');
    expect(code(await answer(mixed.organiser, mixed.id, true))).toBe('result_not_allowed');
    const other = (await view(mixed.players[1]!, mixed.id)).result;
    expect(other?.canAnswer).toBe(true);
    expect((await answer(mixed.players[1]!, mixed.id, true)).json().booking.result.status).toBe('confirmed');
  });
});

describe('answering a result', () => {
  it('counts when one of the other team says so, and tells the others', async () => {
    const match = await played();
    const [first, second, third, fourth] = match.players as [Player, Player, Player, Player];
    const entered = (await enter(first, match.id, input(match.teams))).json().booking as Match;
    expect(entered.canEnterResult).toBe(false);
    expect(entered.result).toMatchObject({ status: 'pending', winner: 'a', setsA: 2, setsB: 0, isCompetitive: true, canAnswer: false });
    expect(entered.result?.teamA.map((place) => place.id)).toEqual(match.teams.teamA);
    expect(await notes(third)).toContain('result_submitted');
    expect(await notes(fourth)).toContain('result_submitted');
    expect(await notes(second)).not.toContain('result_submitted');

    expect((await view(third, match.id)).result?.canAnswer).toBe(true);
    expect((await view(second, match.id)).result?.canAnswer).toBe(false);
    // Not the one who entered it, nor their partner.
    expect(code(await answer(first, match.id, true))).toBe('result_not_allowed');
    expect(code(await answer(second, match.id, true))).toBe('result_not_allowed');
    expect(code(await enter(third, match.id, input(match.teams)))).toBe('result_exists');

    const done = (await answer(third, match.id, true)).json().booking as Match;
    expect(done.result).toMatchObject({ status: 'confirmed', canAnswer: false, confirmsAt: null });
    expect(await notes(first)).toContain('result_confirmed');
    expect(await notes(second)).toContain('result_confirmed');
    expect(await notes(third)).not.toContain('result_confirmed');
    // Nothing can change it any more.
    expect(code(await answer(fourth, match.id, false))).toBe('result_not_allowed');
    expect(code(await enter(first, match.id, input(match.teams)))).toBe('result_exists');
  });

  it('can be turned down, and then entered again within the week', async () => {
    const match = await played();
    const [first, , third] = match.players as [Player, Player, Player];
    await enter(first, match.id, input(match.teams));
    const turned = (await answer(third, match.id, false)).json().booking as Match;
    expect(turned.result?.status).toBe('rejected');
    expect(turned.canEnterResult).toBe(true);
    expect(await notes(first)).toContain('result_rejected');

    const again = await enter(third, match.id, input(match.teams, { sets: [{ a: 3, b: 6 }, { a: 4, b: 6 }] }));
    expect(again.statusCode).toBe(200);
    const result = again.json().booking as Match;
    expect(result.result).toMatchObject({ status: 'pending', winner: 'b', submittedBy: third.id });
    expect((await t.db.select().from(matchResults).where(eq(matchResults.bookingId, match.id))).length).toBe(1);
    expect((await answer(first, match.id, true)).json().booking.result.status).toBe('confirmed');
  });

  it('counts by itself after 24 hours, and not before', async () => {
    const match = await played();
    const [first, second, third] = match.players as [Player, Player, Player];
    await enter(first, match.id, input(match.teams));
    await t.app.results.tick();
    expect((await view(first, match.id)).result?.status).toBe('pending');
    await t.db.update(matchResults).set({ confirmsAt: ago(1) }).where(eq(matchResults.bookingId, match.id));
    await t.app.results.tick();
    expect((await view(third, match.id)).result).toMatchObject({ status: 'confirmed' });
    expect(await notes(second)).toContain('result_confirmed');
    expect(await notes(third)).toContain('result_confirmed');
  });

  it('is only shown to the people who played', async () => {
    const match = await confirmedMatch();
    const outsider = await newPlayer();
    const seen = (await outsider.send('GET', `/api/bookings/${match.id}`)).statusCode;
    expect([403, 404]).toContain(seen);
    const mine = await view(match.players[0]!, match.id);
    expect(mine.result?.status).toBe('confirmed');
  });
});

const change = (player: Player, id: string, body: object) => player.send('POST', `/api/matches/${id}/result/change`, body);
const answerChange = (player: Player, id: string, accept: boolean) =>
  player.send('POST', `/api/matches/${id}/result/change/answer`, { accept });
const swapped = [{ a: 3, b: 6 }, { a: 4, b: 6 }];

describe('correcting a result that counts', () => {
  it('is not for a result that is waiting or was turned down', async () => {
    const match = await played();
    const [first, , third] = match.players as [Player, Player, Player];
    expect(code(await change(first, match.id, input(match.teams)))).toBe('not_found');
    await enter(first, match.id, input(match.teams));
    expect(code(await change(third, match.id, input(match.teams, { sets: swapped })))).toBe('result_not_allowed');
    await answer(third, match.id, false);
    expect(code(await change(third, match.id, input(match.teams, { sets: swapped })))).toBe('result_not_allowed');
    expect((await view(first, match.id)).canChangeResult).toBe(false);
  });

  it('is a proposal: the result stays until one of the other team agrees', async () => {
    const match = await confirmedMatch();
    const [first, second, third, fourth] = match.players as [Player, Player, Player, Player];
    expect((await view(fourth, match.id)).canChangeResult).toBe(true);
    // The one who said it was true by mistake proposes the right score.
    const proposed = (await change(third, match.id, input(match.teams, { sets: swapped }))).json().booking as Match;
    expect(proposed.canChangeResult).toBe(false);
    expect(proposed.result).toMatchObject({ status: 'confirmed', winner: 'a', setsA: 2, changedAt: null });
    expect(proposed.result?.change).toMatchObject({ winner: 'b', setsA: 0, setsB: 2, canAnswer: false, canWithdraw: true });
    expect(proposed.result?.change?.submittedBy).toBe(third.id);

    // Until then everything counts the old result.
    const before = (await first.send('GET', '/api/me/stats')).json() as PlayerStats;
    expect(before).toMatchObject({ played: 1, won: 1 });
    const board = (await first.send('GET', `/api/clubs/${match.club.clubId}/ranking`)).json() as ClubRanking;
    expect(board.entries.find((entry) => entry.player.id === first.id)?.points).toBe(150);

    // Asked: the other team than who proposed. Not the proposer's partner, nor the proposer.
    expect((await view(first, match.id)).result?.change?.canAnswer).toBe(true);
    expect((await view(second, match.id)).result?.change?.canAnswer).toBe(true);
    expect((await view(fourth, match.id)).result?.change?.canAnswer).toBe(false);
    expect(code(await answerChange(third, match.id, true))).toBe('result_not_allowed');
    expect(code(await answerChange(fourth, match.id, true))).toBe('result_not_allowed');
    expect(code(await change(first, match.id, input(match.teams, { sets: [{ a: 7, b: 5 }, { a: 7, b: 6 }] })))).toBe('result_change_pending');
    expect(await notes(first)).toContain('result_change_submitted');
    expect(await notes(second)).toContain('result_change_submitted');
    expect(await notes(fourth)).not.toContain('result_change_submitted');

    const done = (await answerChange(second, match.id, true)).json().booking as Match;
    expect(done.result).toMatchObject({ status: 'confirmed', winner: 'b', setsA: 0, setsB: 2, change: null });
    expect(done.result?.changedAt).not.toBeNull();
    expect(done.canChangeResult).toBe(true);
    expect(await notes(third)).toContain('result_change_confirmed');
    expect(await notes(fourth)).toContain('result_change_confirmed');
    expect(await notes(second)).not.toContain('result_change_confirmed');

    expect(((await first.send('GET', '/api/me/stats')).json() as PlayerStats)).toMatchObject({ played: 1, won: 0, lost: 1, setsWon: 0, setsLost: 2 });
    const after = (await first.send('GET', `/api/clubs/${match.club.clubId}/ranking`)).json() as ClubRanking;
    const points = new Map(after.entries.map((entry) => [entry.player.id, entry.points]));
    expect(points.get(first.id)).toBe(0);
    expect(points.get(third.id)).toBe(150);
    // It can be corrected again, if that was wrong too.
    expect((await change(first, match.id, input(match.teams))).statusCode).toBe(200);
  });

  it('can be turned down or taken back, and then the result is as it was', async () => {
    const match = await confirmedMatch();
    const [first, , third] = match.players as [Player, Player, Player];
    await change(third, match.id, input(match.teams, { sets: swapped }));
    const turned = (await answerChange(first, match.id, false)).json().booking as Match;
    expect(turned.result).toMatchObject({ winner: 'a', change: null, changedAt: null });
    expect(turned.canChangeResult).toBe(true);
    expect(await notes(third)).toContain('result_change_rejected');

    await change(third, match.id, input(match.teams, { sets: swapped }));
    expect((await first.send('DELETE', `/api/matches/${match.id}/result/change`)).statusCode).toBe(404);
    const withdrawn = (await third.send('DELETE', `/api/matches/${match.id}/result/change`)).json().booking as Match;
    expect(withdrawn.result?.change).toBeNull();
    expect(withdrawn.result?.winner).toBe('a');
    expect(code(await answerChange(first, match.id, true))).toBe('not_found');
  });

  it('is never accepted by silence, and is dropped after a day', async () => {
    const match = await confirmedMatch();
    const [first, , third] = match.players as [Player, Player, Player];
    await change(third, match.id, input(match.teams, { sets: swapped }));
    const [proposal] = await t.db.select().from(matchResults).where(eq(matchResults.bookingId, match.id));
    const lasts = new Date(proposal!.change!.expiresAt).getTime() - new Date(proposal!.change!.submittedAt).getTime();
    expect(lasts).toBe(24 * 60 * 60 * 1000);
    await t.app.results.tick();
    expect((await view(first, match.id)).result).toMatchObject({ winner: 'a', change: expect.anything() });

    const [row] = await t.db.select().from(matchResults).where(eq(matchResults.bookingId, match.id));
    await t.db
      .update(matchResults)
      .set({ change: { ...row!.change!, expiresAt: ago(1).toISOString() } })
      .where(eq(matchResults.bookingId, match.id));
    const later = await view(first, match.id);
    expect(later.result).toMatchObject({ winner: 'a', change: null });
    expect(later.canChangeResult).toBe(true);
    expect(code(await answerChange(first, match.id, true))).toBe('not_found');
    expect((await change(third, match.id, input(match.teams, { sets: swapped }))).statusCode).toBe(200);
  });

  it('can be made for a week after the match, and not for longer', async () => {
    const recent = await confirmedMatch({ ageDays: 6 });
    expect((await view(recent.players[0]!, recent.id)).canChangeResult).toBe(true);
    expect((await change(recent.players[2]!, recent.id, input(recent.teams, { sets: swapped }))).statusCode).toBe(200);
    const old = await confirmedMatch({ ageDays: 8 });
    expect((await view(old.players[0]!, old.id)).canChangeResult).toBe(false);
    expect(code(await change(old.players[2]!, old.id, input(old.teams, { sets: swapped })))).toBe('result_too_late');
  });

  it('is checked like a new result, and must be a change', async () => {
    const match = await confirmedMatch();
    const [first, , third] = match.players as [Player, Player, Player];
    expect(code(await change(first, match.id, input(match.teams)))).toBe('result_exists');
    expect(code(await change(first, match.id, input(match.teams, { sets: [{ a: 6, b: 5 }, { a: 6, b: 4 }] })))).toBe('result_score_invalid');
    const [a, b, c, d] = match.places as [string, string, string, string];
    expect(code(await change(first, match.id, input({ teamA: [a, b], teamB: [c, c] })))).toBe('result_teams_invalid');
    expect(code(await change(await newPlayer(), match.id, input(match.teams, { sets: swapped })))).toBe('not_found');
    expect(third).toBeDefined();
    expect(d).toBeDefined();
  });

  it('can change who played with whom', async () => {
    const match = await confirmedMatch();
    const [first, second, third] = match.players as [Player, Player, Player];
    const [a, b, c, d] = match.places as [string, string, string, string];
    expect((await first.send('GET', '/api/me/stats')).json().partners[0].player.id).toBe(second.id);
    // The first one played with the third, not the second.
    expect((await change(first, match.id, input({ teamA: [a, c], teamB: [b, d] }))).statusCode).toBe(200);
    // Asked: the team that the proposal puts against the first one.
    expect((await view(second, match.id)).result?.change?.canAnswer).toBe(true);
    expect((await view(third, match.id)).result?.change?.canAnswer).toBe(false);
    expect(code(await answerChange(third, match.id, true))).toBe('result_not_allowed');
    await answerChange(second, match.id, true);
    expect(((await first.send('GET', '/api/me/stats')).json() as PlayerStats).partners[0]?.player.id).toBe(third.id);
  });

  it('counts at once when the other team is only guests', async () => {
    const match = await played({ guests: 2 });
    const [one] = match.players as [Player, Player];
    const [p0, p1, g0, g1] = match.places as [string, string, string, string];
    await enter(one, match.id, input({ teamA: [p0, p1], teamB: [g0, g1] }, { isCompetitive: false }));
    const changed = (await change(one, match.id, input({ teamA: [p0, p1], teamB: [g0, g1] }, { isCompetitive: false, sets: swapped }))).json().booking as Match;
    expect(changed.result).toMatchObject({ winner: 'b', change: null });
    expect(changed.result?.changedAt).not.toBeNull();
  });
});

describe('statistics', () => {
  const stats = async (player: Player) => (await player.send('GET', '/api/me/stats')).json() as PlayerStats;

  it('are empty before a match', async () => {
    expect(await stats(await newPlayer())).toMatchObject({ played: 0, won: 0, lost: 0, winRate: null, streak: 0, form: [], partners: [], rivals: [] });
  });

  it('add up wins, sets, form, partners and rivals, from confirmed matches only', async () => {
    const me = await newPlayer();
    const [partner, rival1, rival2] = [await newPlayer(), await newPlayer(), await newPlayer()];
    // Match 1: won 2-0, competitive. Match 2: lost 1-2, friendly. Match 3: won but turned down.
    const results: [typeof sets, boolean, boolean][] = [
      [sets, true, true],
      [[{ a: 6, b: 2 }, { a: 3, b: 6 }, { a: 4, b: 6 }], false, true],
      [sets, true, false],
    ];
    for (const [index, [score, isCompetitive, isConfirmed]] of results.entries()) {
      const c = await createClub(t);
      const booking = (await me.send('POST', '/api/bookings', at(c.courtId, 18))).json().booking as Match;
      const others = [partner, rival1, rival2];
      await me.send('POST', `/api/matches/${booking.id}/invites`, { userIds: others.map((p) => p.id) });
      for (const p of others) await p.send('POST', `/api/matches/${booking.id}/respond`, { accept: true });
      // Later matches end earlier, so that "the latest" has an order.
      await t.db.update(bookings).set({ startsAt: ago(200 - index * 40), endsAt: ago(110 - index * 40) }).where(eq(bookings.id, booking.id));
      const places = (await view(me, booking.id)).players.map((p) => p.id);
      await enter(me, booking.id, input({ teamA: [places[0]!, places[1]!], teamB: [places[2]!, places[3]!] }, { sets: score, isCompetitive }));
      await answer(rival1, booking.id, isConfirmed);
    }
    const mine = await stats(me);
    expect(mine).toMatchObject({
      played: 2,
      won: 1,
      lost: 1,
      winRate: 50,
      setsWon: 3,
      setsLost: 2,
      competitivePlayed: 1,
      competitiveWon: 1,
      form: ['lost', 'won'],
      streak: -1,
    });
    expect(mine.partners).toHaveLength(1);
    expect(mine.partners[0]).toMatchObject({ player: { id: partner.id }, played: 2, won: 1 });
    expect(mine.rivals.map((rival) => rival.player.id).sort()).toEqual([rival1.id, rival2.id].sort());
    expect(mine.rivals[0]).toMatchObject({ played: 2, won: 1 });
    // The partner's own numbers are the same two matches.
    expect(await stats(partner)).toMatchObject({ played: 2, won: 1 });
    expect((await stats(rival1)).won).toBe(1);
  });

  it('do not show someone who blocked me, and no longer show who deleted their account', async () => {
    const match = await confirmedMatch();
    const [first, second, third] = match.players as [Player, Player, Player];
    expect((await stats(first)).partners[0]?.player.id).toBe(second.id);
    await second.send('PUT', `/api/players/${first.id}/block`);
    expect((await stats(first)).partners).toEqual([]);
    expect((await stats(first)).rivals).toHaveLength(2);
    const { version } = (await third.send('GET', '/api/me/deletion')).json();
    expect((await third.send('POST', '/api/me/deletion', { password: PASSWORD, version, deleteMessages: false })).statusCode).toBe(204);
    await idle();
    expect((await stats(first)).rivals).toHaveLength(1);
    // The match itself is still theirs, with an empty name.
    const view1 = (await view(first, match.id)).result!;
    expect(view1.status).toBe('confirmed');
    expect(view1.teamB.find((place) => place.id === match.places[2])?.player?.firstName).toBe('');
    expect((await stats(first)).played).toBe(1);
  });
});

describe('the club ranking', () => {
  const ranking = async (player: { send: Player['send'] }, club: Club, period = 'month') =>
    (await player.send('GET', `/api/clubs/${club.clubId}/ranking?period=${period}`)).json() as ClubRanking;

  it('gives 100 for a win and 25 for each set won, only for competitive matches there', async () => {
    const club = await createClub(t);
    const other = await createClub(t);
    const won = await confirmedMatch({ club });
    await confirmedMatch({ club, isCompetitive: false });
    await confirmedMatch({ club: other });
    const viewer = won.players[0]!;
    const list = await ranking(viewer, club);
    expect(list.period).toBe('month');
    const byId = new Map(list.entries.map((entry) => [entry.player.id, entry]));
    expect(byId.get(won.players[0]!.id)).toMatchObject({ points: 150, played: 1, won: 1 });
    expect(byId.get(won.players[1]!.id)).toMatchObject({ points: 150, played: 1, won: 1 });
    expect(byId.get(won.players[2]!.id)).toMatchObject({ points: 0, played: 1, won: 0 });
    // The friendly match and the one at the other club added nothing.
    expect(list.entries).toHaveLength(4);
    expect(list.entries.map((entry) => entry.rank)).toEqual([1, 2, 3, 4]);
    expect(list.entries[0]!.points).toBe(150);
    expect(list.me).toBeNull();
    const elsewhere = (await ranking(viewer, other)).entries.map((entry) => entry.player.id);
    expect(elsewhere).toHaveLength(4);
    expect(elsewhere.some((id) => list.entries.some((entry) => entry.player.id === id))).toBe(false);
  });

  it('counts sets for who lost a set, and leaves out old matches in the month', async () => {
    const club = await createClub(t);
    const lost = await confirmedMatch({ club, sets: [{ a: 6, b: 2 }, { a: 3, b: 6 }, { a: 6, b: 4 }] });
    await confirmedMatch({ club, ageDays: 40 });
    const list = await ranking(lost.players[0]!, club);
    const byId = new Map(list.entries.map((entry) => [entry.player.id, entry]));
    expect(byId.get(lost.players[0]!.id)).toMatchObject({ points: 100 + 2 * 25, played: 1 });
    expect(byId.get(lost.players[2]!.id)).toMatchObject({ points: 25, played: 1 });
    expect(list.entries).toHaveLength(4);
    expect((await ranking(lost.players[0]!, club, 'all')).entries).toHaveLength(8);
  });

  it('leaves out who does not want to be found, who blocked me and who deleted their account', async () => {
    const club = await createClub(t);
    const match = await confirmedMatch({ club });
    const [first, second, third, fourth] = match.players as [Player, Player, Player, Player];
    await t.db.update(playerProfiles).set({ isSearchable: false }).where(eq(playerProfiles.userId, second.id));
    await third.send('PUT', `/api/players/${first.id}/block`);
    const { version } = (await fourth.send('GET', '/api/me/deletion')).json();
    await fourth.send('POST', '/api/me/deletion', { password: PASSWORD, version, deleteMessages: false });
    await idle();
    expect((await ranking(first, club)).entries.map((entry) => entry.player.id)).toEqual([first.id]);
    // They see themselves, though, even when they cannot be found.
    expect((await ranking(second, club)).entries.map((entry) => entry.player.id).sort()).toEqual([first.id, second.id, third.id].sort());
  });

  it('is for approved clubs and for players', async () => {
    const player = await newPlayer();
    expect((await player.send('GET', '/api/clubs/nothing/ranking')).statusCode).toBe(404);
    expect((await t.client().send('GET', '/api/clubs/nothing/ranking')).statusCode).toBe(401);
    expect((await player.send('GET', '/api/clubs/nothing/ranking?period=year')).statusCode).toBe(400);
  });
});

describe('the data download', () => {
  it('holds the result of each match, with the names as the player may see them', async () => {
    const match = await confirmedMatch();
    const [first] = match.players as [Player];
    const files = await downloadFiles(first);
    const matches = JSON.parse(files.get('matches.json')!.toString('utf8')) as { result: { status: string; winner: string; enteredByMe: boolean; teamA: string[] } | null }[];
    const withResult = matches.find((entry) => entry.result);
    expect(withResult?.result).toMatchObject({ status: 'confirmed', winner: 'a', enteredByMe: true });
    expect(withResult?.result?.teamA).toHaveLength(2);
  });
});

describe('levels from matches', () => {
  const levelOf = async (player: Player) => (await player.user()).player.level as number;
  const myLevel = async (player: Player, id: string) => (await view(player, id)).result?.myLevel ?? null;

  it('moves everyone in a competitive match: the winners up, the losers down', async () => {
    const match = await confirmedMatch();
    await idle();
    const [winner, partner, loser, other] = match.players as [Player, Player, Player, Player];
    expect(await levelOf(winner)).toBeGreaterThan(3);
    expect(await levelOf(partner)).toBeGreaterThan(3);
    expect(await levelOf(loser)).toBeLessThan(3);
    expect(await levelOf(other)).toBeLessThan(3);
    expect(await myLevel(winner, match.id)).toEqual({ before: 3, after: await levelOf(winner) });
    const stats = (await winner.send('GET', '/api/me/stats')).json() as PlayerStats;
    expect(stats.levels).toEqual([{ date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), level: await levelOf(winner), before: 3 }]);
    expect((await winner.user()).player).toMatchObject({ isLevelLocked: true, levelReliability: expect.any(Number) });
  });

  it('leaves levels alone after a friendly match', async () => {
    const match = await confirmedMatch({ isCompetitive: false });
    await idle();
    for (const player of match.players) expect(await levelOf(player)).toBe(3);
    expect(await myLevel(match.players[0]!, match.id)).toBeNull();
    expect((await match.players[0]!.user()).player.isLevelLocked).toBe(false);
  });

  it('lets the level be declared again until a match counted, and then not any more', async () => {
    const match = await played();
    const [first, , third] = match.players as [Player, Player, Player];
    expect((await first.send('PATCH', '/api/me', { level: 5 })).statusCode).toBe(200);
    expect(await levelOf(first)).toBe(5);
    await enter(first, match.id, input(match.teams));
    await answer(third, match.id, true);
    await idle();
    const locked = await first.send('PATCH', '/api/me', { level: 2 });
    expect(locked.statusCode).toBe(409);
    expect(code(locked)).toBe('level_locked');
    expect((await first.send('PATCH', '/api/me', { preferredSide: 'left' })).statusCode).toBe(200);
  });

  it('works matches in the order they were played, whenever they were confirmed', async () => {
    const club = await createClub(t);
    const earlier = await played({ club, minutesAgo: 600 });
    const later = await played({ club, minutesAgo: 60, people: earlier.players });
    const [first, , third] = earlier.players as [Player, Player, Player, Player];
    // The later match is confirmed first.
    await enter(first, later.id, input(later.teams));
    await answer(third, later.id, true);
    await idle();
    expect((await myLevel(first, later.id))?.before).toBe(3);
    await enter(first, earlier.id, input(earlier.teams));
    await answer(third, earlier.id, true);
    await idle();
    const start = await myLevel(first, earlier.id);
    expect(start?.before).toBe(3);
    expect((await myLevel(first, later.id))?.before).toBe(start?.after);
    expect(await levelOf(first)).toBe((await myLevel(first, later.id))?.after);
    expect(await levelOf(first)).toBeGreaterThan(start!.after);
  });

  it('works a corrected result in again, and the matches after it', async () => {
    const club = await createClub(t);
    const earlier = await played({ club, minutesAgo: 600 });
    const later = await played({ club, minutesAgo: 60, people: earlier.players });
    const [first, , third] = earlier.players as [Player, Player, Player, Player];
    for (const match of [earlier, later]) {
      await enter(first, match.id, input(match.teams));
      await answer(third, match.id, true);
    }
    await idle();
    expect((await myLevel(first, earlier.id))!.after).toBeGreaterThan(3);
    const before = (await myLevel(first, later.id))!;
    // The other team won the first match after all.
    expect((await change(first, earlier.id, input(earlier.teams, { sets: swapped }))).statusCode).toBe(200);
    expect((await answerChange(third, earlier.id, true)).statusCode).toBe(200);
    await idle();
    const corrected = (await myLevel(first, earlier.id))!;
    expect(corrected.after).toBeLessThan(3);
    const afterwards = (await myLevel(first, later.id))!;
    expect(afterwards.before).toBe(corrected.after);
    expect(afterwards.after).not.toBe(before.after);
    expect(await levelOf(first)).toBe(afterwards.after);
  });

  it('takes a match out of the level and the statistics when its booking is cancelled', async () => {
    const match = await confirmedMatch();
    await idle();
    const [first] = match.players as [Player];
    expect(await levelOf(first)).toBeGreaterThan(3);
    await t.db.update(bookings).set({ status: 'cancelled' }).where(eq(bookings.id, match.id));
    await t.app.results.tick();
    expect(await levelOf(first)).toBe(3);
    expect(((await first.send('GET', '/api/me/stats')).json() as PlayerStats).played).toBe(0);
  });

  it('takes the level back when a correction makes the match friendly', async () => {
    const match = await confirmedMatch();
    await idle();
    const [first, , third] = match.players as [Player, Player, Player];
    expect(await levelOf(first)).toBeGreaterThan(3);
    expect((await change(first, match.id, input(match.teams, { isCompetitive: false }))).statusCode).toBe(200);
    expect((await answerChange(third, match.id, true)).statusCode).toBe(200);
    await idle();
    expect(await levelOf(first)).toBe(3);
    expect(await myLevel(first, match.id)).toBeNull();
  });
});
