import { addDays, DEFAULT_TIMEZONE, toMoment } from '@bookpadel/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookings, bookingSlots, clubs } from '../src/db/schema.ts';
import { at, createClub, day, h, today } from './club-helpers.ts';
import { createTestApp, type TestApp } from './helpers.ts';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
const newClub = (overrides?: Record<string, unknown>) => createClub(t, overrides);

describe('finding a court', () => {
  it('shows only approved clubs, to anyone', async () => {
    const club = await newClub();
    const visitor = t.client();
    const shown = (await visitor.send('GET', `/api/clubs/${club.clubId}`)).json().club;
    expect(shown).toMatchObject({ name: club.name, bookingWindowDays: 14 });
    expect(shown).not.toHaveProperty('priceRules');
    expect(shown).not.toHaveProperty('statusNote');
    await t.db.update(clubs).set({ status: 'suspended' }).where(eq(clubs.id, club.clubId));
    expect((await visitor.send('GET', `/api/clubs/${club.clubId}`)).statusCode).toBe(404);
    expect((await visitor.send('GET', `/api/clubs/${club.clubId}/availability?date=${day}`)).statusCode).toBe(404);
    expect((await visitor.send('GET', `/api/clubs?q=${encodeURIComponent(club.name)}`)).json().clubs).toEqual([]);
  });

  it('searches by name or town without needing diacritics, and takes % literally', async () => {
    const club = await newClub({ name: 'Țintă 100% Padel', city: 'Târgu Mureș', county: 'MS' });
    const names = async (query: string) =>
      (await t.client().send('GET', `/api/clubs?${query}`)).json().clubs.map((found: { name: string }) => found.name);
    expect(await names('q=tinta')).toEqual([club.name]);
    expect(await names('q=targu%20mures')).toEqual([club.name]);
    expect(await names('q=100%25%20p')).toEqual([club.name]);
    expect(await names('q=t%25a')).toEqual([]);
    expect(await names('county=MS&type=single')).toEqual([club.name]);
    expect(await names('county=MS&q=cluj')).toEqual([]);
  });

  it('lists prices and free times for the searched type and date', async () => {
    const club = await newClub({ name: 'Doar simplu', county: 'TL' });
    await club.send('PUT', `/api/club/courts/${club.courtId}`, { name: 'Terenul 1', type: 'double', environment: 'indoor', isActive: false });
    const search = async (query: string) => (await t.client().send('GET', `/api/clubs?county=TL&${query}`)).json().clubs;
    const [card] = await search(`date=${day}`);
    expect(card).toMatchObject({ courts: { single: 1, double: 0 }, priceFrom: 10_000 });
    expect(card.starts).toHaveLength(31);
    expect(await search(`date=${day}&type=double`)).toEqual([]);
    expect((await search(`date=${addDays(today, 15)}`))[0].starts).toEqual([]);
    expect((await search(`date=${addDays(today, -1)}`))[0].starts).toEqual([]);
  });
});

describe('booking', () => {
  it('needs a player account', async () => {
    const club = await newClub();
    expect((await t.client().send('POST', '/api/bookings', at(club.courtId, 18))).statusCode).toBe(401);
    expect((await club.send('POST', '/api/bookings', at(club.courtId, 18))).statusCode).toBe(403);
  });

  it('reserves the court, freezes price and cancellation rule, and emails both sides', async () => {
    const club = await newClub();
    const player = await t.register();
    const response = await player.send('POST', '/api/bookings', at(club.courtId, 13, { duration: 120, expectedPrice: 26_000 }));
    expect(response.statusCode).toBe(201);
    const booking = response.json().booking;
    const startsAt = toMoment(day, h(13), DEFAULT_TIMEZONE)!;
    expect(booking).toMatchObject({
      status: 'confirmed', date: day, start: h(13), duration: 120, price: 26_000,
      startsAt: startsAt.toISOString(),
      freeCancelUntil: new Date(startsAt.getTime() - 24 * 3_600_000).toISOString(),
      club: { name: club.name }, court: { name: 'Terenul 1' },
    });
    await club.send('PUT', '/api/club/booking-rules', { durations: [60], cancellationHours: 72, bookingWindowDays: 7 });
    expect((await player.send('GET', `/api/bookings/${booking.id}`)).json().booking).toEqual(booking);

    await t.app.background.idle();
    const toPlayer = t.mails.findLast((mail) => mail.to === player.email);
    expect(toPlayer?.subject).toMatch(/^Rezervare confirmată: .*13:00–15:00$/);
    expect(toPlayer?.text).toContain('260 lei');
    expect(t.mails.findLast((mail) => mail.to === club.email)?.subject).toMatch(/^Rezervare nouă: Terenul 1/);
  });

  it('gives the court to exactly one of many players asking at the same moment', async () => {
    const club = await newClub();
    const players = [];
    for (let i = 0; i < 12; i++) players.push(await t.register());
    // Overlapping, not identical: 18:00, 18:30 and 19:00.
    const responses = await Promise.all(
      players.map((player, i) => player.send('POST', '/api/bookings', at(club.courtId, 18 + (i % 3) / 2))),
    );
    const codes = responses.map((response) => response.statusCode);
    expect(codes.filter((code) => code === 201)).toHaveLength(1);
    expect(codes.filter((code) => code === 409)).toHaveLength(11);
    expect(responses.filter((r) => r.statusCode === 409).every((r) => r.json().error.code === 'slot_taken')).toBe(true);
    const rows = await t.db.select().from(bookings).where(eq(bookings.courtId, club.courtId));
    const slots = await t.db.select().from(bookingSlots).where(eq(bookingSlots.courtId, club.courtId));
    expect([rows.length, slots.length]).toEqual([1, 3]);
  });

  it('allows back-to-back bookings and other courts', async () => {
    const club = await newClub();
    const player = await t.register();
    for (const [court, start] of [[club.courtId, 18], [club.courtId, 19.5], [club.courtId, 16.5], [club.smallCourtId, 18]] as const) {
      expect((await player.send('POST', '/api/bookings', at(court, start))).statusCode).toBe(201);
    }
    const free = (await player.send('GET', `/api/clubs/${club.clubId}/availability?date=${day}`)).json().courts[0].starts;
    const starts = free.map((item: { start: number }) => item.start / 60);
    expect(starts).toContain(15.5);
    expect(starts).not.toContain(16);
    expect(starts).not.toContain(20.5);
    expect(starts).toContain(21);
  });

  it.each([
    ['too far ahead', { date: addDays(today, 15) }, 'slot_unavailable'],
    ['in the past', { date: addDays(today, -1) }, 'slot_unavailable'],
    ['before opening', { start: h(7), expectedPrice: 0 }, 'slot_unavailable'],
    ['past closing', { start: h(23) }, 'slot_unavailable'],
    ['with an outdated price', { expectedPrice: 1 }, 'price_changed'],
  ])('refuses a booking %s', async (_name, overrides, code) => {
    const club = await newClub();
    const player = await t.register();
    const response = await player.send('POST', '/api/bookings', at(club.courtId, 18, overrides));
    expect(response.json().error.code).toBe(code);
  });

  it('refuses closed days, lengths the club does not offer, and courts or clubs that are not active', async () => {
    const club = await newClub();
    const player = await t.register();
    const attempt = async (overrides = {}) => {
      const response = await player.send('POST', '/api/bookings', at(club.courtId, 18, overrides));
      return response.json().error?.code ?? response.statusCode;
    };
    await club.send('PUT', '/api/club/booking-rules', { durations: [60, 120], cancellationHours: 24, bookingWindowDays: 14 });
    expect(await attempt()).toBe('slot_unavailable');
    await club.send('PUT', '/api/club/booking-rules', { durations: [90], cancellationHours: 24, bookingWindowDays: 14 });
    const closure = { startDate: day, endDate: day, reason: null };
    const closureId = (await club.send('POST', '/api/club/closures', closure)).json().club.closures[0].id;
    expect(await attempt()).toBe('slot_unavailable');
    await club.send('DELETE', `/api/club/closures/${closureId}`);
    const court = { name: 'Terenul 1', type: 'double', environment: 'indoor' };
    await club.send('PUT', `/api/club/courts/${club.courtId}`, { ...court, isActive: false });
    expect(await attempt()).toBe('not_found');
    await club.send('PUT', `/api/club/courts/${club.courtId}`, { ...court, isActive: true });
    await t.db.update(clubs).set({ status: 'pending' }).where(eq(clubs.id, club.clubId));
    expect(await attempt()).toBe('not_found');
    await t.db.update(clubs).set({ status: 'approved' }).where(eq(clubs.id, club.clubId));
    expect(await attempt()).toBe(201);
  });

  it('limits upcoming bookings, even when they are made at once', async () => {
    const club = await newClub();
    const player = await t.register();
    const requests = [club.courtId, club.smallCourtId].flatMap((court) =>
      [8, 9.5, 11, 14, 15.5, 17, 18.5].map((start) => player.send('POST', '/api/bookings', at(court, start))),
    );
    const codes = (await Promise.all(requests)).map((response) => response.statusCode);
    expect(codes.filter((code) => code === 201)).toHaveLength(10);
  });
});

describe('cancelling', () => {
  it('frees the court, tells the club and keeps the booking out of the upcoming list', async () => {
    const club = await newClub();
    const player = await t.register();
    const { id } = (await player.send('POST', '/api/bookings', at(club.courtId, 18))).json().booking;
    const list = async () => (await player.send('GET', '/api/bookings')).json().bookings.map((b: { id: string }) => b.id);
    expect(await list()).toEqual([id]);
    const cancelled = await player.send('POST', `/api/bookings/${id}/cancel`);
    expect(cancelled.json().booking).toMatchObject({ status: 'cancelled', cancelledBy: 'player' });
    expect(await list()).toEqual([]);
    expect((await player.send('GET', '/api/bookings?scope=past')).json().bookings).toMatchObject([{ id, status: 'cancelled' }]);
    expect((await player.send('POST', `/api/bookings/${id}/cancel`)).statusCode).toBe(404);
    await t.app.background.idle();
    expect(t.mails.findLast((mail) => mail.to === club.email)?.subject).toMatch(/^Rezervare anulată/);
    const other = await t.register();
    expect((await other.send('POST', '/api/bookings', at(club.courtId, 18))).statusCode).toBe(201);
  });

  it("is not possible after the start, nor for someone else's booking", async () => {
    const club = await newClub();
    const player = await t.register();
    const { id } = (await player.send('POST', '/api/bookings', at(club.courtId, 18))).json().booking;
    const stranger = await t.register();
    expect((await stranger.send('GET', `/api/bookings/${id}`)).statusCode).toBe(404);
    expect((await stranger.send('POST', `/api/bookings/${id}/cancel`)).statusCode).toBe(404);
    const otherClub = await newClub();
    expect((await otherClub.send('POST', `/api/club/calendar/${id}/cancel`, { reason: null })).statusCode).toBe(404);
    await t.db.update(bookings).set({ startsAt: new Date(Date.now() - 60_000) }).where(eq(bookings.id, id));
    expect((await player.send('POST', `/api/bookings/${id}/cancel`)).json().error.code).toBe('booking_started');
  });
});

describe('club calendar', () => {
  const manual = (courtId: string, overrides: Record<string, unknown> = {}) => ({
    kind: 'manual', courtId, date: day, start: h(10), duration: 60, customerName: 'Dl. Ionescu', customerPhone: '0722 000 000', note: '', price: 10_000, ...overrides,
  });

  it('shows player bookings next to what the club adds, and neither can overlap', async () => {
    const club = await newClub();
    const player = await t.register();
    await player.send('POST', '/api/bookings', at(club.courtId, 18));
    expect((await club.send('POST', '/api/club/calendar', manual(club.courtId))).statusCode).toBe(200);
    const block = { kind: 'block', courtId: club.courtId, date: day, start: h(6), duration: 120, note: 'Curățenie' };
    const { entries } = (await club.send('POST', '/api/club/calendar', block)).json();
    expect(entries).toMatchObject([
      { kind: 'block', start: h(6), note: 'Curățenie', price: null },
      { kind: 'manual', customerName: 'Dl. Ionescu', customerContact: '0722 000 000', price: 10_000 },
      { kind: 'player', customerName: 'Ștefan Popa', customerContact: player.email, price: 24_000 },
    ]);
    expect((await club.send('POST', '/api/club/calendar', manual(club.courtId, { start: h(19) }))).json().error.code).toBe('slot_taken');
    expect((await player.send('POST', '/api/bookings', at(club.courtId, 9.5))).json().error.code).toBe('slot_taken');
  });

  it('shows entries that run past midnight on both days', async () => {
    const club = await newClub();
    await club.send('POST', '/api/club/calendar', manual(club.courtId, { start: h(23), duration: 120 }));
    const entries = async (date: string) => (await club.send('GET', `/api/club/calendar?date=${date}`)).json().entries;
    expect(await entries(day)).toHaveLength(1);
    expect(await entries(addDays(day, 1))).toMatchObject([{ date: day, start: h(23), duration: 120 }]);
    expect(await entries(addDays(day, 2))).toEqual([]);
  });

  it('cancels with a reason, which the player gets by email', async () => {
    const club = await newClub();
    const player = await t.register({ locale: 'en' });
    const { id } = (await player.send('POST', '/api/bookings', at(club.courtId, 18))).json().booking;
    expect((await club.send('POST', `/api/club/calendar/${id}/cancel`, { reason: 'Inundație' })).statusCode).toBe(204);
    expect((await player.send('GET', `/api/bookings/${id}`)).json().booking).toMatchObject({
      status: 'cancelled', cancelledBy: 'club', cancelReason: 'Inundație',
    });
    await t.app.background.idle();
    const mail = t.mails.findLast((candidate) => candidate.to === player.email);
    expect(mail?.subject).toMatch(/^Booking cancelled by the club/);
    expect(mail?.text).toContain('Reason: Inundație');
  });

  it("cannot use another club's court", async () => {
    const club = await newClub();
    const other = await newClub();
    expect((await club.send('POST', '/api/club/calendar', manual(other.courtId))).statusCode).toBe(404);
  });

  it('keeps a court with upcoming bookings, and the history of one that had some', async () => {
    const club = await newClub();
    const player = await t.register();
    const { id } = (await player.send('POST', '/api/bookings', at(club.courtId, 18))).json().booking;
    expect((await club.send('DELETE', `/api/club/courts/${club.courtId}`)).json().error.code).toBe('court_has_bookings');
    await player.send('POST', `/api/bookings/${id}/cancel`);
    const courts = (await club.send('DELETE', `/api/club/courts/${club.courtId}`)).json().club.courts;
    expect(courts.map((court: { name: string }) => court.name)).toEqual(['Mic']);
    expect((await player.send('GET', `/api/bookings/${id}`)).json().booking.court.name).toBe('Terenul 1');
    expect((await player.send('POST', '/api/bookings', at(club.courtId, 18))).statusCode).toBe(404);
    const again = { name: 'Terenul 1', type: 'double', environment: 'indoor', isActive: true };
    expect((await club.send('POST', '/api/club/courts', again)).statusCode).toBe(200);
    expect((await club.send('PUT', `/api/club/courts/${club.courtId}`, again)).statusCode).toBe(404);
  });
});
