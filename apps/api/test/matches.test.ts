import type { Match, MatchPlayer } from '@bookpadel/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookings, users } from '../src/db/schema.ts';
import { at, createClub } from './club-helpers.ts';
import { createTestApp, type TestApp } from './helpers.ts';

let t: TestApp;
let club: Awaited<ReturnType<typeof createClub>>;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

type Player = Awaited<ReturnType<typeof newPlayer>>;
async function newPlayer(firstName: string, level?: number) {
  const player = await t.register({ firstName, lastName: 'Test' });
  if (level) await player.send('PATCH', '/api/me', { level });
  return { ...player, id: (await player.user()).id as string };
}
/** A new match on its own club, so times never clash. */
async function newMatch(organiser: Player, small = false): Promise<Match> {
  club = await createClub(t);
  return (await organiser.send('POST', '/api/bookings', at(small ? club.smallCourtId : club.courtId, 18))).json().booking;
}
const invite = (organiser: Player, match: Match, ...players: Player[]) =>
  organiser.send('POST', `/api/matches/${match.id}/invites`, { userIds: players.map((player) => player.id) });
const answer = (player: Player, match: Match, accept = true) =>
  player.send('POST', `/api/matches/${match.id}/respond`, { accept });
const view = async (player: Player, match: Match) => {
  const response = await player.send('GET', `/api/bookings/${match.id}`);
  return response.statusCode === 200 ? (response.json().booking as Match) : response.statusCode;
};
const names = (match: Match | number, status = 'joined') =>
  (match as Match).players.filter((p) => p.status === status).map((p: MatchPlayer) => p.player?.firstName ?? p.guestName);
const notes = async (player: Player) => {
  await t.app.background.idle();
  return (await player.send('GET', '/api/inbox/notifications')).json().notifications.map((n: { type: string }) => n.type);
};
const settings = { visibility: 'open', joinMode: 'instant', levelMin: null, levelMax: null };
const code = (response: { json(): { error: { code: string } } }) => response.json().error.code;

describe('invitations', () => {
  it('bring people in, with a notification and an email', async () => {
    const [ana, vlad, ioana] = [await newPlayer('Ana'), await newPlayer('Vlad'), await newPlayer('Ioana')];
    const match = await newMatch(ana);
    expect(match).toMatchObject({ capacity: 4, freeSpots: 3, isOrganiser: true, myStatus: 'joined', visibility: 'private' });
    expect(await view(vlad, match)).toBe(404);

    const invited = (await invite(ana, match, vlad, ioana)).json().booking;
    expect(names(invited, 'invited')).toEqual(['Vlad', 'Ioana']);
    expect(invited.freeSpots).toBe(3);
    expect(await notes(vlad)).toEqual(['match_invite']);
    expect(t.mails.findLast((mail) => mail.to === vlad.email)?.subject).toMatch(/^Ana Test te invită la padel/);
    expect((await vlad.send('GET', '/api/bookings?scope=pending')).json().bookings).toHaveLength(1);
    // Before accepting they see who plays, not who else was asked.
    const seen = await view(vlad, match);
    expect(names(seen)).toEqual(['Ana']);
    expect((seen as Match).players).toHaveLength(2);
    expect((seen as Match).conversationId).toBeNull();

    const joined = (await answer(vlad, match)).json().booking;
    expect(joined).toMatchObject({ myStatus: 'joined', freeSpots: 2 });
    expect(joined.conversationId).toEqual(expect.any(String));
    expect(names(joined)).toEqual(['Ana', 'Vlad']);
    expect((await vlad.send('GET', '/api/bookings')).json().bookings).toHaveLength(1);
    expect((await answer(ioana, match, false)).json().booking).toBeNull();
    expect(await view(ioana, match)).toBe(404);
    expect(await notes(ana)).toEqual(['match_declined', 'match_joined']);
    expect(names(await view(ana, match), 'declined')).toEqual(['Ioana']);
    expect(names(await view(vlad, match), 'declined')).toEqual([]);
  });

  it('give the last spot to exactly one of many who accept at once', async () => {
    const ana = await newPlayer('Ana');
    const match = await newMatch(ana, true);
    const friends = [];
    for (let i = 0; i < 6; i++) friends.push(await newPlayer(`P${'abcdef'[i]}`));
    await invite(ana, match, ...friends);
    const codes = (await Promise.all(friends.map((friend) => answer(friend, match)))).map((r) => r.statusCode);
    expect(codes.filter((c) => c === 200)).toHaveLength(1);
    expect(codes.filter((c) => c === 409)).toHaveLength(5);
    expect(names(await view(ana, match))).toHaveLength(2);
  });

  it('can only be sent, changed and answered by the right people', async () => {
    const [ana, vlad, stranger] = [await newPlayer('Ana'), await newPlayer('Vlad'), await newPlayer('Străin')];
    const match = await newMatch(ana);
    await invite(ana, match, vlad);
    await answer(vlad, match);
    const entry = (await view(ana, match) as Match).players[0]!.id;
    for (const player of [vlad, stranger]) {
      expect((await invite(player, match, stranger)).statusCode).toBe(404);
      expect((await player.send('POST', `/api/matches/${match.id}/guests`, { name: 'Gigi' })).statusCode).toBe(404);
      expect((await player.send('PUT', `/api/matches/${match.id}/settings`, settings)).statusCode).toBe(404);
      expect((await player.send('PUT', `/api/matches/${match.id}/link`, { on: true })).statusCode).toBe(404);
      expect((await player.send('DELETE', `/api/matches/${match.id}/players/${entry}`)).statusCode).toBe(404);
      expect((await player.send('POST', `/api/bookings/${match.id}/cancel`)).statusCode).toBe(404);
    }
    expect((await answer(stranger, match)).statusCode).toBe(404);
    expect((await stranger.send('POST', `/api/matches/${match.id}/join`)).statusCode).toBe(404);
    expect((await ana.send('POST', `/api/matches/${match.id}/leave`)).statusCode).toBe(404);
    expect((await ana.send('DELETE', `/api/matches/${match.id}/players/${entry}`)).statusCode).toBe(404);
    expect((await invite(ana, match, { ...stranger, id: club.clubId })).statusCode).toBe(403);
  });

  it('stop at ten unanswered ones', async () => {
    const ana = await newPlayer('Ana');
    const match = await newMatch(ana);
    const many = [];
    for (let i = 0; i < 11; i++) many.push(await newPlayer('Multe'));
    expect((await invite(ana, match, ...many.slice(0, 10))).statusCode).toBe(200);
    expect(code(await invite(ana, match, many[10]!))).toBe('too_many_invites');
    expect((await invite(ana, match, many[0]!)).statusCode).toBe(200);
  });

  it('can be sent again to the same people for the next match', async () => {
    const [ana, vlad, ioana] = [await newPlayer('Ana'), await newPlayer('Vlad'), await newPlayer('Ioana')];
    const first = await newMatch(ana);
    await invite(ana, first, vlad, ioana);
    await answer(vlad, first);
    const again = await ana.send('POST', '/api/bookings', at(club.courtId, 20, { inviteFrom: first.id }));
    expect(names(again.json().booking, 'invited')).toEqual(['Vlad']);
    // Not for a match I was not in.
    const other = await newPlayer('Altcineva');
    const copied = await other.send('POST', '/api/bookings', at(club.courtId, 10, { inviteFrom: first.id }));
    expect(copied.json().booking.players).toHaveLength(1);
  });
});

describe('players in a match', () => {
  it('can be guests, and the court never holds too many', async () => {
    const ana = await newPlayer('Ana');
    const match = await newMatch(ana);
    const guest = (name: string) => ana.send('POST', `/api/matches/${match.id}/guests`, { name });
    expect((await guest('<b>X</b>')).statusCode).toBe(400);
    for (const name of ['Gigi', 'Nelu', 'Costel']) await guest(name);
    expect(code(await guest('Prea mulți'))).toBe('match_full');
    const full = (await view(ana, match)) as Match;
    expect(names(full)).toEqual(['Ana', 'Gigi', 'Nelu', 'Costel']);
    await ana.send('DELETE', `/api/matches/${match.id}/players/${full.players[1]!.id}`);
    expect(names(await view(ana, match))).toEqual(['Ana', 'Nelu', 'Costel']);
    const calendar = await club.send('GET', `/api/club/calendar?date=${match.date}`);
    expect(calendar.json().entries[0]).toMatchObject({ customerName: 'Ana Test', players: ['Nelu', 'Costel'] });
  });

  it('can leave or be taken out, which also closes the chat for them', async () => {
    const [ana, vlad, ioana] = [await newPlayer('Ana'), await newPlayer('Vlad'), await newPlayer('Ioana')];
    const match = await newMatch(ana);
    await invite(ana, match, vlad, ioana);
    await answer(vlad, match);
    const { conversationId } = (await answer(ioana, match)).json().booking;
    const room = `/api/conversations/${conversationId}/messages`;
    await t.app.background.idle();
    expect((await vlad.send('POST', room, { body: 'Salut!' })).statusCode).toBe(201);

    expect((await vlad.send('POST', `/api/matches/${match.id}/leave`)).statusCode).toBe(204);
    expect(await view(vlad, match)).toBe(404);
    expect((await vlad.send('GET', room)).statusCode).toBe(404);
    expect((await vlad.send('POST', room, { body: 'Încă aici?' })).statusCode).toBe(404);

    await t.app.background.idle();
    const entry = ((await view(ana, match)) as Match).players.find((p) => p.player?.id === ioana.id)!;
    await ana.send('DELETE', `/api/matches/${match.id}/players/${entry.id}`);
    expect((await ioana.send('GET', room)).statusCode).toBe(404);
    expect((await notes(ioana))[0]).toBe('match_removed');
    const events = (await ana.send('GET', room)).json().messages.map((m: { event: string | null; body: string }) => m.event ?? m.body);
    expect(events).toEqual(['joined', 'joined', 'Salut!', 'left', 'removed']);
    // Someone taken out cannot come back alone, but can be invited again.
    await ana.send('PUT', `/api/matches/${match.id}/settings`, settings);
    expect((await ioana.send('POST', `/api/matches/${match.id}/join`)).statusCode).toBe(404);
    await invite(ana, match, ioana);
    expect((await answer(ioana, match)).statusCode).toBe(200);
  });

  it('all hear about a cancellation, by the organiser or the club', async () => {
    for (const byClub of [false, true]) {
      const [ana, vlad, ioana] = [await newPlayer('Ana'), await newPlayer('Vlad'), await newPlayer('Ioana')];
      const match = await newMatch(ana);
      await invite(ana, match, vlad, ioana);
      await answer(vlad, match);
      if (byClub) await club.send('POST', `/api/club/calendar/${match.id}/cancel`, { reason: 'Ploaie' });
      else await ana.send('POST', `/api/bookings/${match.id}/cancel`);
      expect((await notes(vlad))[0]).toBe('match_cancelled');
      expect((await notes(ioana))[0]).toBe('match_cancelled');
      expect((await notes(ana)).includes('match_cancelled')).toBe(byClub);
      const subject = t.mails.findLast((mail) => mail.to === vlad.email)?.subject;
      expect(subject).toMatch(byClub ? /^Rezervare anulată de club/ : /^Meci anulat/);
      expect(await view(vlad, match)).toMatchObject({ status: 'cancelled' });
      expect(code(await answer(ioana, match))).toBe('match_over');
    }
  });

  it('cannot change a match that has started', async () => {
    const [ana, vlad] = [await newPlayer('Ana'), await newPlayer('Vlad')];
    const match = await newMatch(ana);
    await invite(ana, match, vlad);
    await t.db.update(bookings).set({ startsAt: new Date(Date.now() - 60_000) }).where(eq(bookings.id, match.id));
    expect(code(await answer(vlad, match))).toBe('match_over');
    expect(code(await ana.send('POST', `/api/matches/${match.id}/guests`, { name: 'Gigi' }))).toBe('match_over');
  });
});

describe('open matches', () => {
  const publish = (organiser: Player, match: Match, overrides = {}) =>
    organiser.send('PUT', `/api/matches/${match.id}/settings`, { ...settings, ...overrides });
  const found = async (player: Player, query = '') =>
    (await player.send('GET', `/api/matches/open?${query}`)).json().matches.map((m: Match) => m.id) as string[];

  it('are listed for fitting levels until they are full', async () => {
    const [ana, good, beginner, unknown] = [await newPlayer('Ana', 3.5), await newPlayer('Bun', 4), await newPlayer('Nou', 1.5), await newPlayer('Fără')];
    const match = await newMatch(ana, true);
    expect(await found(good)).not.toContain(match.id);
    expect((await publish(ana, match, { levelMin: 4.5, levelMax: 3 })).statusCode).toBe(400);
    await publish(ana, match, { levelMin: 3, levelMax: 4.5 });
    expect(await found(good)).toContain(match.id);
    expect(await found(beginner)).not.toContain(match.id);
    expect(await found(beginner, 'anyLevel=true')).toContain(match.id);
    expect(await found(good, 'county=B')).not.toContain(match.id);
    expect(await found(good, `date=${match.date}&county=CJ`)).toContain(match.id);
    expect(await found(ana)).not.toContain(match.id);
    expect(code(await beginner.send('POST', `/api/matches/${match.id}/join`))).toBe('level_mismatch');
    expect(code(await unknown.send('POST', `/api/matches/${match.id}/join`))).toBe('level_required');
    expect((await good.send('POST', `/api/matches/${match.id}/join`)).json().booking).toMatchObject({ myStatus: 'joined', freeSpots: 0 });
    expect(await found(beginner, 'anyLevel=true')).not.toContain(match.id);
    expect((await notes(ana))[0]).toBe('match_joined');
  });

  it('can ask the organiser first', async () => {
    const [ana, vlad, ioana] = [await newPlayer('Ana'), await newPlayer('Vlad'), await newPlayer('Ioana')];
    const match = await newMatch(ana);
    await publish(ana, match, { joinMode: 'request' });
    for (const player of [vlad, ioana]) {
      expect((await player.send('POST', `/api/matches/${match.id}/join`)).json().booking.myStatus).toBe('requested');
    }
    expect(code(await vlad.send('POST', `/api/matches/${match.id}/join`))).toBe('already_in_match');
    expect(await notes(ana)).toEqual(['match_request', 'match_request']);
    const requests = ((await view(ana, match)) as Match).players.filter((p) => p.status === 'requested');
    const entryOf = (player: Player) => requests.find((entry) => entry.player?.id === player.id)!.id;
    expect(names(await view(vlad, match), 'requested')).toEqual(['Vlad']);
    expect((await vlad.send('POST', `/api/matches/${match.id}/players/${entryOf(vlad)}/accept`)).statusCode).toBe(404);
    await ana.send('POST', `/api/matches/${match.id}/players/${entryOf(vlad)}/accept`);
    await ana.send('DELETE', `/api/matches/${match.id}/players/${entryOf(ioana)}`);
    expect(await notes(vlad)).toEqual(['match_accepted']);
    expect(t.mails.findLast((mail) => mail.to === vlad.email)?.subject).toMatch(/^Ai fost acceptat/);
    expect(await notes(ioana)).toEqual(['match_rejected']);
    expect((await ioana.send('POST', `/api/matches/${match.id}/join`)).statusCode).toBe(404);
    expect(names(await view(ana, match))).toEqual(['Ana', 'Vlad']);
  });

  it('leave out only the matches a player is already part of, however many', async () => {
    const [ana, vlad] = [await newPlayer('Ana'), await newPlayer('Vlad')];
    const matches: Match[] = [];
    for (let i = 0; i < 8; i++) {
      const match = await newMatch(ana);
      await publish(ana, match);
      matches.push(match);
    }
    const [invited, declined, requested, free, ...joined] = matches;
    await publish(ana, requested!, { joinMode: 'request' });
    await invite(ana, invited!, vlad);
    await invite(ana, declined!, vlad);
    await answer(vlad, declined!, false);
    await vlad.send('POST', `/api/matches/${requested!.id}/join`);
    for (const match of joined) await vlad.send('POST', `/api/matches/${match.id}/join`);
    const ids = await found(vlad);
    expect(ids).toContain(free!.id);
    expect(ids).toContain(declined!.id);
    for (const match of [invited!, requested!, ...joined]) expect(ids).not.toContain(match.id);
    // Those Vlad joined are still listed for others, with the spot he took.
    const other = await newPlayer('Altul');
    const seen = (await other.send('GET', '/api/matches/open')).json().matches as Match[];
    expect(seen.find((match) => match.id === joined[0]!.id)?.freeSpots).toBe(2);
  });

  it('disappear when their organiser is suspended or blocked', async () => {
    const [ana, vlad] = [await newPlayer('Ana'), await newPlayer('Vlad')];
    const match = await newMatch(ana);
    await publish(ana, match);
    expect(await found(vlad)).toContain(match.id);
    await ana.send('PUT', `/api/players/${vlad.id}/block`);
    expect(await found(vlad)).not.toContain(match.id);
    expect(await view(vlad, match)).toBe(404);
    expect((await vlad.send('POST', `/api/matches/${match.id}/join`)).statusCode).toBe(404);
    const other = await newPlayer('Altul');
    await t.db.update(users).set({ status: 'suspended' }).where(eq(users.id, ana.id));
    expect(await found(other)).not.toContain(match.id);
  });
});

describe('players who blocked each other', () => {
  const block = (who: Player, whom: Player) => who.send('PUT', `/api/players/${whom.id}/block`);
  const unblock = (who: Player, whom: Player) => who.send('DELETE', `/api/players/${whom.id}/block`);
  const publish = (organiser: Player, match: Match, joinMode = 'instant') =>
    organiser.send('PUT', `/api/matches/${match.id}/settings`, { ...settings, joinMode });
  const found = async (player: Player) =>
    (await player.send('GET', '/api/matches/open')).json().matches.map((m: Match) => m.id) as string[];
  const pending = async (player: Player) =>
    (await player.send('GET', '/api/bookings?scope=pending')).json().bookings.map((m: Match) => m.id) as string[];
  const entryOf = async (organiser: Player, match: Match, player: Player) =>
    ((await view(organiser, match)) as Match).players.find((p) => p.player?.id === player.id)!.id;
  const accept = async (organiser: Player, match: Match, player: Player) =>
    organiser.send('POST', `/api/matches/${match.id}/players/${await entryOf(organiser, match, player)}/accept`);
  const linkTo = async (organiser: Player, match: Match) =>
    (await organiser.send('PUT', `/api/matches/${match.id}/link`, { on: true })).json().booking.inviteToken as string;
  const byLink = (player: Player, token: string) => player.send('POST', `/api/invite-links/${token}/join`);
  /** Ana's match with Vlad in it, and Ioana who is not. */
  async function withVlad() {
    const [ana, vlad, ioana] = [await newPlayer('Ana'), await newPlayer('Vlad'), await newPlayer('Ioana')];
    const match = await newMatch(ana);
    await invite(ana, match, vlad);
    await answer(vlad, match);
    return { ana, vlad, ioana, match };
  }

  // Whoever of the two blocked, it is the same.
  describe.each(['the one inside', 'the one outside'])('by %s', (blocker) => {
    const blockBetween = (inside: Player, outside: Player) =>
      blocker === 'the one inside' ? block(inside, outside) : block(outside, inside);

    it('do not find, see or join the open match', async () => {
      const { ana, vlad, ioana, match } = await withVlad();
      await publish(ana, match);
      expect(await found(ioana)).toContain(match.id);
      await blockBetween(vlad, ioana);
      expect(await found(ioana)).not.toContain(match.id);
      expect(await view(ioana, match)).toBe(404);
      expect(code(await ioana.send('POST', `/api/matches/${match.id}/join`))).toBe('not_found');
      expect(names(await view(ana, match))).toEqual(['Ana', 'Vlad']);
    });

    it('cannot ask to join it', async () => {
      const { ana, vlad, ioana, match } = await withVlad();
      await publish(ana, match, 'request');
      await blockBetween(vlad, ioana);
      expect(code(await ioana.send('POST', `/api/matches/${match.id}/join`))).toBe('not_found');
      expect(names(await view(ana, match), 'requested')).toEqual([]);
      expect(await notes(ana)).not.toContain('match_request');
    });

    it('find its link as if it did not exist', async () => {
      const { ana, vlad, ioana, match } = await withVlad();
      const token = await linkTo(ana, match);
      await blockBetween(vlad, ioana);
      const preview = await ioana.send('GET', `/api/invite-links/${token}`);
      const missing = await ioana.send('GET', `/api/invite-links/${'x'.repeat(token.length)}`);
      expect([preview.statusCode, preview.body]).toEqual([404, missing.body]);
      const joined = await byLink(ioana, token);
      expect([joined.statusCode, joined.body]).toEqual([404, missing.body]);
      expect(names(await view(ana, match))).toEqual(['Ana', 'Vlad']);
    });

    it('cannot be invited, and the organiser is not told why', async () => {
      const { ana, vlad, ioana, match } = await withVlad();
      await blockBetween(vlad, ioana);
      const refused = await invite(ana, match, ioana);
      const noSuchPlayer = await invite(ana, match, { ...ioana, id: club.clubId });
      expect([refused.statusCode, code(refused)]).toEqual([403, 'player_unavailable']);
      expect(refused.body).toBe(noSuchPlayer.body);
      expect(names(await view(ana, match), 'invited')).toEqual([]);
      expect(await notes(ioana)).toEqual([]);
      expect(t.mails.filter((mail) => mail.to === ioana.email && mail.subject.includes('te invită'))).toEqual([]);
    });

    it('cannot use an invitation from before', async () => {
      const { ana, vlad, ioana, match } = await withVlad();
      await invite(ana, match, ioana);
      expect(await pending(ioana)).toEqual([match.id]);
      await blockBetween(vlad, ioana);
      expect(await pending(ioana)).toEqual([]);
      expect(await view(ioana, match)).toBe(404);
      expect(code(await answer(ioana, match))).toBe('not_found');
      // For the organiser nothing happened.
      expect(names(await view(ana, match), 'invited')).toEqual(['Ioana']);
    });

    it('cannot use an invitation as a way into the open match', async () => {
      const { ana, vlad, ioana, match } = await withVlad();
      await invite(ana, match, ioana);
      await publish(ana, match);
      await blockBetween(vlad, ioana);
      expect(code(await ioana.send('POST', `/api/matches/${match.id}/join`))).toBe('not_found');
      expect(await view(ioana, match)).toBe(404);
    });

    it('cannot be let in after asking', async () => {
      const { ana, vlad, ioana, match } = await withVlad();
      await publish(ana, match, 'request');
      await ioana.send('POST', `/api/matches/${match.id}/join`);
      await blockBetween(vlad, ioana);
      expect(await pending(ioana)).toEqual([]);
      expect(await view(ioana, match)).toBe(404);
      expect(code(await ioana.send('POST', `/api/matches/${match.id}/join`))).toBe('not_found');
      expect(code(await accept(ana, match, ioana))).toBe('player_unavailable');
      // Inviting someone who asked is a yes, so that is no way in either.
      expect(code(await invite(ana, match, ioana))).toBe('player_unavailable');
      expect(names(await view(ana, match))).toEqual(['Ana', 'Vlad']);
    });

    it('cannot get into a match of the other', async () => {
      const [ana, ioana] = [await newPlayer('Ana'), await newPlayer('Ioana')];
      const match = await newMatch(ana);
      await publish(ana, match);
      const token = await linkTo(ana, match);
      await blockBetween(ana, ioana);
      expect(await found(ioana)).not.toContain(match.id);
      expect((await ioana.send('GET', `/api/invite-links/${token}`)).statusCode).toBe(404);
      expect(code(await byLink(ioana, token))).toBe('not_found');
      expect(code(await invite(ana, match, ioana))).toBe('player_unavailable');
    });

    it('both stay when they are in already, and still share the chat', async () => {
      const { ana, vlad, ioana, match } = await withVlad();
      await publish(ana, match);
      const token = await linkTo(ana, match);
      const { conversationId } = (await byLink(ioana, token)).json().booking;
      await blockBetween(vlad, ioana);
      const room = `/api/conversations/${conversationId}/messages`;
      for (const [writer, reader] of [[vlad, ioana], [ioana, vlad]] as const) {
        expect((await writer.send('POST', room, { body: `De la ${writer.id}` })).statusCode).toBe(201);
        expect((await reader.send('GET', room)).body).toContain(`De la ${writer.id}`);
        expect(names(await view(writer, match))).toEqual(['Ana', 'Vlad', 'Ioana']);
        expect((await writer.send('GET', '/api/bookings')).json().bookings).toHaveLength(1);
        // The link still leads them to their match.
        expect((await writer.send('GET', `/api/invite-links/${token}`)).statusCode).toBe(200);
        expect((await byLink(writer, token)).statusCode).toBe(200);
      }
    });

    it('both stay when one of them booked', async () => {
      const { ana, vlad, match } = await withVlad();
      const token = await linkTo(ana, match);
      await blockBetween(ana, vlad);
      expect(await view(vlad, match)).toMatchObject({ myStatus: 'joined', conversationId: expect.any(String) });
      expect((await byLink(vlad, token)).statusCode).toBe(200);
    });

    it('cannot come back after leaving', async () => {
      const { ana, vlad, ioana, match } = await withVlad();
      const token = await linkTo(ana, match);
      await byLink(ioana, token);
      await blockBetween(vlad, ioana);
      expect((await ioana.send('POST', `/api/matches/${match.id}/leave`)).statusCode).toBe(204);
      expect(code(await byLink(ioana, token))).toBe('not_found');
      expect(code(await invite(ana, match, ioana))).toBe('player_unavailable');
    });
  });

  it('learn nothing from a full match or another level', async () => {
    const { ana, vlad, ioana, match } = await withVlad();
    await ana.send('PUT', `/api/matches/${match.id}/settings`, { ...settings, levelMin: 6, levelMax: 7 });
    const token = await linkTo(ana, match);
    await invite(ana, match, ioana);
    for (const name of ['Gigi', 'Nelu']) await ana.send('POST', `/api/matches/${match.id}/guests`, { name });
    await block(vlad, ioana);
    expect(code(await answer(ioana, match))).toBe('not_found');
    expect(code(await byLink(ioana, token))).toBe('not_found');
    expect(code(await ioana.send('POST', `/api/matches/${match.id}/join`))).toBe('not_found');
  });

  it('that are only invited do not hold the spot from each other', async () => {
    const [ana, vlad, ioana] = [await newPlayer('Ana'), await newPlayer('Vlad'), await newPlayer('Ioana')];
    const match = await newMatch(ana);
    await block(vlad, ioana);
    expect((await invite(ana, match, vlad, ioana)).statusCode).toBe(200);
    expect(await pending(ioana)).toEqual([match.id]);
    expect((await answer(vlad, match)).statusCode).toBe(200);
    expect(await pending(ioana)).toEqual([]);
    expect(code(await answer(ioana, match))).toBe('not_found');
  });

  it('that accept at the same moment do not both get in', async () => {
    for (let round = 0; round < 5; round++) {
      const [ana, vlad, ioana] = [await newPlayer('Ana'), await newPlayer('Vlad'), await newPlayer('Ioana')];
      const match = await newMatch(ana);
      await block(vlad, ioana);
      await invite(ana, match, vlad, ioana);
      const statuses = await Promise.all([answer(vlad, match), answer(ioana, match)]);
      expect(statuses.map((response) => response.statusCode).sort()).toEqual([200, 404]);
      expect(names(await view(ana, match))).toHaveLength(2);
    }
  });

  it('that asked are not let in together', async () => {
    const [ana, vlad, ioana] = [await newPlayer('Ana'), await newPlayer('Vlad'), await newPlayer('Ioana')];
    const match = await newMatch(ana);
    await publish(ana, match, 'request');
    for (const player of [vlad, ioana]) await player.send('POST', `/api/matches/${match.id}/join`);
    await block(vlad, ioana);
    expect(code(await invite(ana, match, vlad, ioana))).toBe('player_unavailable');
    expect(names(await view(ana, match))).toEqual(['Ana']);
    expect(names(await view(ana, match), 'requested')).toEqual(['Vlad', 'Ioana']);
  });

  it('get the same answer as someone who was suspended', async () => {
    const { ana, ioana, match } = await withVlad();
    await publish(ana, match, 'request');
    await ioana.send('POST', `/api/matches/${match.id}/join`);
    await t.db.update(users).set({ status: 'suspended' }).where(eq(users.id, ioana.id));
    expect(code(await accept(ana, match, ioana))).toBe('player_unavailable');
    expect(names(await view(ana, match))).toEqual(['Ana', 'Vlad']);
  });

  it('are free again when it is undone or the other is gone', async () => {
    const { ana, vlad, ioana, match } = await withVlad();
    await invite(ana, match, ioana);
    await block(ioana, vlad);
    expect(await pending(ioana)).toEqual([]);
    await unblock(ioana, vlad);
    expect(await pending(ioana)).toEqual([match.id]);
    await block(vlad, ioana);
    await vlad.send('POST', `/api/matches/${match.id}/leave`);
    expect(await pending(ioana)).toEqual([match.id]);
    expect((await answer(ioana, match)).statusCode).toBe(200);
  });

  it('do not get in the way of others, or of matches they are not in', async () => {
    const { ana, vlad, ioana, match } = await withVlad();
    await block(vlad, ioana);
    const other = await newPlayer('Altul');
    const token = await linkTo(ana, match);
    expect((await byLink(other, token)).statusCode).toBe(200);
    const elsewhere = await newMatch(await newPlayer('Altcineva'));
    expect(await view(ioana, elsewhere)).toBe(404);
  });

  it('are only shown to the organiser of a match', async () => {
    const { vlad, ioana, match } = await withVlad();
    const outsider = await newPlayer('Străin');
    await block(vlad, ioana);
    expect(code(await invite(outsider, match, ioana))).toBe('not_found');
    await block(outsider, ioana);
    expect(code(await invite(outsider, match, ioana))).toBe('not_found');
  });

  it('are left out when a group is invited again', async () => {
    const { ana, vlad, ioana, match } = await withVlad();
    await invite(ana, match, ioana);
    await answer(ioana, match);
    await block(vlad, ana);
    const again = await ana.send('POST', '/api/bookings', at(club.courtId, 20, { inviteFrom: match.id }));
    expect(names(again.json().booking, 'invited')).toEqual(['Ioana']);
  });
});

describe('invite links', () => {
  it('show little to visitors and let players in until they are turned off', async () => {
    const [ana, vlad, ioana] = [await newPlayer('Ana', 5), await newPlayer('Vlad', 1), await newPlayer('Ioana')];
    const match = await newMatch(ana);
    const link = async (on: boolean) => (await ana.send('PUT', `/api/matches/${match.id}/link`, { on })).json().booking.inviteToken;
    const token = await link(true);
    const visitor = t.client();
    const preview = await visitor.send('GET', `/api/invite-links/${token}`);
    expect(preview.json().match).toMatchObject({ organiserName: 'Ana', playerNames: ['Ana'], freeSpots: 3, clubName: club.name });
    expect(preview.body).not.toMatch(new RegExp(`Test|${match.id}|${ana.id}`));
    expect((await visitor.send('POST', `/api/invite-links/${token}/join`)).statusCode).toBe(401);
    expect((await club.send('POST', `/api/invite-links/${token}/join`)).statusCode).toBe(403);

    const joined = (await vlad.send('POST', `/api/invite-links/${token}/join`)).json().booking;
    expect(joined).toMatchObject({ id: match.id, myStatus: 'joined', inviteToken: null });
    expect((await vlad.send('POST', `/api/invite-links/${token}/join`)).statusCode).toBe(200);
    expect(names(await view(ana, match))).toEqual(['Ana', 'Vlad']);

    const renewed = await link(true);
    expect((await ioana.send('POST', `/api/invite-links/${token}/join`)).statusCode).toBe(404);
    await link(false);
    expect((await visitor.send('GET', `/api/invite-links/${renewed}`)).statusCode).toBe(404);
  });
});
