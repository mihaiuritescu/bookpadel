import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { users } from '../src/db/schema.ts';
import { createTestApp, uploadForm, type TestApp } from './helpers.ts';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const h = (hours: number) => hours * 60;
const profile = {
  name: 'Padel Nord', description: '', county: 'B', city: 'București', address: 'Str. Exemplu 1',
  phone: '0700 000 000', website: 'padelnord.ro', amenities: ['parking', 'showers'],
};
const court = { name: 'Terenul 1', type: 'double', environment: 'indoor', isActive: true };
const hours = [{ weekday: 1, start: h(8), end: h(22) }];
const rules = [{ courtId: null, weekdays: [1], start: h(8), end: h(22), pricePerHour: 15_000 }];

async function newOwner() {
  const owner = await t.register({ accountType: 'club' });
  await owner.send('POST', '/api/club', profile);
  return owner;
}
async function readyOwner() {
  const owner = await newOwner();
  await owner.send('POST', '/api/club/courts', court);
  await owner.send('PUT', '/api/club/hours', { hours });
  const response = await owner.send('PUT', '/api/club/prices', { rules });
  return { ...owner, clubId: response.json().club.id as string };
}
async function newAdmin() {
  const admin = await t.register({ locale: 'en' });
  await t.db.update(users).set({ role: 'admin' }).where(eq(users.email, admin.email));
  return admin;
}

describe('access', () => {
  it('keeps players out of club pages and clubs out of admin pages', async () => {
    const player = await t.register();
    const owner = await newOwner();
    expect((await t.client().send('GET', '/api/club')).statusCode).toBe(401);
    expect((await player.send('POST', '/api/club', profile)).statusCode).toBe(403);
    expect((await player.send('GET', '/api/admin/clubs')).statusCode).toBe(403);
    expect((await owner.send('GET', '/api/admin/clubs')).statusCode).toBe(403);
  });

  it("does not let an owner touch another club's courts, prices, closures or photos", async () => {
    const victim = await newOwner();
    const courtId = (await victim.send('POST', '/api/club/courts', court)).json().club.courts[0].id;
    const closure = { startDate: '2099-12-24', endDate: '2099-12-26', reason: 'Crăciun' };
    const closureId = (await victim.send('POST', '/api/club/closures', closure)).json().club.closures[0].id;
    const image = await sharp({ create: { width: 9, height: 9, channels: 3, background: 'red' } }).png().toBuffer();
    const { payload, headers } = uploadForm(image);
    const photoId = (await victim.send('POST', '/api/club/photos', payload, headers)).json().club.photos[0].id;
    const before = (await victim.send('GET', '/api/club')).body;

    const attacker = await newOwner();
    const attempts = await Promise.all([
      attacker.send('PUT', `/api/club/courts/${courtId}`, { ...court, name: 'Furat' }),
      attacker.send('DELETE', `/api/club/courts/${courtId}`),
      attacker.send('DELETE', `/api/club/closures/${closureId}`),
      attacker.send('PUT', '/api/club/prices', { rules: [{ ...rules[0], courtId }] }),
      attacker.send('PUT', `/api/club/photos/${photoId}/cover`),
      attacker.send('DELETE', `/api/club/photos/${photoId}`),
    ]);
    expect(attempts.map((response) => response.statusCode)).toEqual(attempts.map(() => 404));
    expect((await victim.send('GET', '/api/club')).body).toBe(before);
  });
});

describe('setup', () => {
  it('starts without a club and allows exactly one', async () => {
    const owner = await t.register({ accountType: 'club' });
    expect((await owner.send('GET', '/api/club')).json()).toEqual({ club: null });
    expect((await owner.send('POST', '/api/club/courts', court)).statusCode).toBe(404);
    const created = await owner.send('POST', '/api/club', { ...profile, status: 'approved' });
    expect(created.statusCode).toBe(201);
    expect(created.json().club).toMatchObject({
      status: 'draft', description: null, website: 'https://padelnord.ro', durations: [60, 90, 120], cancellationHours: 24,
    });
    expect((await owner.send('POST', '/api/club', profile)).json().error.code).toBe('club_exists');
  });

  it('manages courts, with names unique inside the club only', async () => {
    const owner = await newOwner();
    await owner.send('POST', '/api/club/courts', court);
    expect((await owner.send('POST', '/api/club/courts', { ...court, name: 'TERENUL 1' })).json().error.code).toBe('court_name_taken');
    const [first] = (await owner.send('POST', '/api/club/courts', { ...court, name: 'Terenul 2', type: 'single' })).json().club.courts;
    expect((await owner.send('PUT', `/api/club/courts/${first.id}`, { ...court, name: 'Terenul 2' })).statusCode).toBe(409);
    const same = await owner.send('PUT', `/api/club/courts/${first.id}`, court);
    expect(same.statusCode).toBe(200);
    const updated = await owner.send('PUT', `/api/club/courts/${first.id}`, { ...court, name: 'Central', isActive: false });
    expect(updated.json().club.courts).toMatchObject([
      { name: 'Central', isActive: false },
      { name: 'Terenul 2', type: 'single' },
    ]);
    const other = await newOwner();
    expect((await other.send('POST', '/api/club/courts', { ...court, name: 'Central' })).statusCode).toBe(200);
  });

  it('replaces opening hours and prices, and keeps the old ones when the new are wrong', async () => {
    const owner = await newOwner();
    await owner.send('PUT', '/api/club/hours', { hours: [...hours, { weekday: 1, start: h(6), end: h(7) }] });
    await owner.send('PUT', '/api/club/prices', { rules });
    const clash = await owner.send('PUT', '/api/club/hours', { hours: [...hours, { weekday: 1, start: h(21), end: h(23) }] });
    expect(clash.json().error.fields).toEqual({ 'hours.1': 'time_overlap' });
    const double = await owner.send('PUT', '/api/club/prices', { rules: [...rules, ...rules] });
    expect(double.json().error.fields).toEqual({ 'rules.1': 'time_overlap' });
    expect((await owner.send('GET', '/api/club')).json().club).toMatchObject({
      hours: [{ weekday: 1, start: h(6), end: h(7) }, hours[0]],
      priceRules: rules,
    });
  });

  it("removes a court's own prices together with the court", async () => {
    const owner = await newOwner();
    const [{ id }] = (await owner.send('POST', '/api/club/courts', court)).json().club.courts;
    await owner.send('PUT', '/api/club/prices', { rules: [...rules, { ...rules[0], courtId: id }] });
    expect((await owner.send('DELETE', `/api/club/courts/${id}`)).json().club).toMatchObject({ courts: [], priceRules: rules });
  });

  it('saves booking rules and closures', async () => {
    const owner = await newOwner();
    const saved = await owner.send('PUT', '/api/club/booking-rules', { durations: [120, 90], cancellationHours: 12, bookingWindowDays: 30 });
    expect(saved.json().club).toMatchObject({ durations: [90, 120], cancellationHours: 12, bookingWindowDays: 30 });
    expect((await owner.send('PUT', '/api/club/booking-rules', { durations: [45], cancellationHours: 12, bookingWindowDays: 30 })).statusCode).toBe(400);
    expect((await owner.send('PUT', '/api/club/booking-rules', { durations: [], cancellationHours: 12, bookingWindowDays: 30 })).statusCode).toBe(400);

    const closure = { startDate: '2099-12-24', endDate: '2099-12-26', reason: null };
    const [added] = (await owner.send('POST', '/api/club/closures', closure)).json().club.closures;
    expect(added).toMatchObject(closure);
    expect((await owner.send('DELETE', `/api/club/closures/${added.id}`)).json().club.closures).toEqual([]);
  });

  it('stores photos, changes the cover, deletes files and stops at the limit', async () => {
    const owner = await newOwner();
    const image = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: 'green' } }).jpeg().toBuffer();
    const { payload, headers } = uploadForm(image);
    const upload = () => owner.send('POST', '/api/club/photos', payload, headers);
    const files = () => readdir(join(t.uploadsDir, 'clubs')).catch(() => []);
    const before = (await files()).length;

    await upload();
    const [first, second] = (await upload()).json().club.photos;
    const served = await owner.send('GET', first.url);
    expect(await sharp(served.rawPayload).metadata()).toMatchObject({ width: 1600, height: 800, format: 'webp' });
    const covered = await owner.send('PUT', `/api/club/photos/${second.id}/cover`);
    expect(covered.json().club.photos.map((photo: { id: string }) => photo.id)).toEqual([second.id, first.id]);

    for (let i = 0; i < 6; i++) expect((await upload()).statusCode).toBe(200);
    expect((await upload()).json().error.code).toBe('limit_reached');
    expect(await files()).toHaveLength(before + 8);
    expect((await owner.send('DELETE', `/api/club/photos/${first.id}`)).json().club.photos).toHaveLength(7);
    expect(await files()).toHaveLength(before + 7);
  });
});

describe('approval', () => {
  it('needs a complete club', async () => {
    const owner = await newOwner();
    expect((await owner.send('POST', '/api/club/submit')).json().error.code).toBe('club_incomplete');
  });

  it('goes from request to rejection, correction, approval and suspension, with emails', async () => {
    const admin = await newAdmin();
    const owner = await readyOwner();
    const lastMail = async (to: string) => {
      await t.app.background.idle();
      return t.mails.findLast((mail) => mail.to === to);
    };
    const decide = (decision: string, note: string | null = null) =>
      admin.send('POST', `/api/admin/clubs/${owner.clubId}/decision`, { decision, note });

    expect((await decide('approve')).statusCode).toBe(409);
    expect((await owner.send('POST', '/api/club/submit')).json().club.status).toBe('pending');
    expect((await owner.send('POST', '/api/club/submit')).statusCode).toBe(409);
    expect((await lastMail(admin.email))?.subject).toBe('New club to review: Padel Nord');
    const listed = (await admin.send('GET', '/api/admin/clubs?status=pending')).json().clubs;
    expect(listed).toContainEqual(expect.objectContaining({ id: owner.clubId, status: 'pending' }));

    expect((await decide('reject')).json().error.fields).toEqual({ note: 'required' });
    expect((await decide('reject', 'Adresa <b>lipsă</b>')).json()).toMatchObject({
      club: { status: 'rejected', statusNote: 'Adresa <b>lipsă</b>' },
      owner: { email: owner.email },
    });
    const rejection = await lastMail(owner.email);
    expect(rejection?.subject).toBe('Padel Nord are nevoie de modificări');
    expect(rejection?.html).not.toContain('<b>lipsă');

    expect((await owner.send('POST', '/api/club/submit')).json().club).toMatchObject({ status: 'pending', statusNote: null });
    expect((await decide('approve')).json().club.status).toBe('approved');
    expect((await lastMail(owner.email))?.subject).toBe('Padel Nord a fost aprobat');
    expect((await decide('suspend', 'Plângeri')).json().club.status).toBe('suspended');
    expect((await owner.send('POST', '/api/club/submit')).statusCode).toBe(409);
    expect((await decide('approve')).json().club).toMatchObject({ status: 'approved', statusNote: null });
  });

  it('answers 404 for clubs that do not exist', async () => {
    const admin = await newAdmin();
    expect((await admin.send('GET', '/api/admin/clubs/nope')).statusCode).toBe(404);
  });
});
