import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { messages, users } from '../src/db/schema.ts';
import { at, createClub } from './club-helpers.ts';
import { createTestApp, type TestApp } from './helpers.ts';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp({ PRIVACY_EMAIL: 'date@bookpadel.example' });
});
afterAll(() => t.close());

const DAY_MS = 24 * 60 * 60 * 1000;
const idle = () => t.app.background.idle();
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);
const YEAR = 365.25;

let counter = 0;
const letters = () => [...String(++counter).padStart(4, '0')].map((digit) => 'bcdfghjklm'[Number(digit)]).join('');
type Player = Awaited<ReturnType<typeof newPlayer>>;
async function newPlayer() {
  const player = await t.register({ firstName: `Nf${letters()}`, lastName: 'Uitat' });
  return { ...player, id: (await player.user()).id as string };
}
const row = async (player: Player) => (await t.db.select().from(users).where(eq(users.id, player.id)))[0]!;
const setUsed = (player: Player, patch: Partial<typeof users.$inferInsert>) =>
  t.db.update(users).set(patch).where(eq(users.id, player.id));
const mailsTo = (player: Player) => t.mails.filter((mail) => mail.to === player.email);
const run = async () => {
  await t.app.unusedAccounts.run();
  await idle();
};
/** Warned a month ago, and unused for 3 years. */
const overdue = (player: Player) => setUsed(player, { lastActiveAt: daysAgo(3 * YEAR + 1), inactivityWarnedAt: daysAgo(31) });

describe('accounts unused for 3 years', () => {
  it('leaves new and recently used accounts alone', async () => {
    const [fresh, nearly] = [await newPlayer(), await newPlayer()];
    await setUsed(nearly, { lastActiveAt: daysAgo(3 * YEAR - 60) });
    await run();
    expect((await row(fresh)).inactivityWarnedAt).toBeNull();
    expect((await row(nearly)).inactivityWarnedAt).toBeNull();
    expect(mailsTo(nearly)).toHaveLength(1); // only the one for registering
  });

  it('warns once, a month before the three years are over', async () => {
    const player = await newPlayer();
    await setUsed(player, { lastActiveAt: daysAgo(3 * YEAR - 20) });
    await run();
    const warned = (await row(player)).inactivityWarnedAt;
    expect(warned).not.toBeNull();
    const warning = mailsTo(player).at(-1)!;
    expect(warning.subject).toContain('va fi șters');
    expect(warning.text).toContain('/login');
    await run();
    expect(mailsTo(player)).toHaveLength(2);
    expect((await row(player)).status).toBe('active');
  });

  it('tries again when the warning could not be sent', async () => {
    const player = await newPlayer();
    await setUsed(player, { lastActiveAt: daysAgo(3 * YEAR - 20) });
    const send = t.mailer.send;
    t.mailer.send = async () => {
      throw new Error('mail server down');
    };
    await run();
    t.mailer.send = send;
    expect((await row(player)).inactivityWarnedAt).toBeNull();
    await run();
    expect((await row(player)).inactivityWarnedAt).not.toBeNull();
  });

  it('does not delete before the month is over, not even after 3 years', async () => {
    const player = await newPlayer();
    await setUsed(player, { lastActiveAt: daysAgo(3 * YEAR + 1), inactivityWarnedAt: daysAgo(10) });
    await run();
    expect((await row(player)).status).toBe('active');
  });

  it('deletes after the warning, keeps the messages without the name, and says why', async () => {
    const [gone, friend] = [await newPlayer(), await newPlayer()];
    const conversation = (await gone.send('POST', `/api/conversations/with/${friend.id}`, { body: 'salut vechi' })).json().message
      .conversationId as string;
    await friend.send('POST', `/api/conversations/${conversation}/messages`, { body: 'cu bine' });
    await overdue(gone);
    await run();
    const deleted = await row(gone);
    expect(deleted.status).toBe('deleted');
    expect(deleted.firstName).not.toContain('Nf');
    const kept = await t.db.select().from(messages).where(eq(messages.conversationId, conversation));
    expect(kept.map((message) => message.body)).toContain('salut vechi');
    const last = mailsTo(gone).at(-1)!;
    expect(last.subject).toContain('a fost șters');
    expect(last.text).toContain('3 ani');
    expect((await gone.send('GET', '/api/auth/session')).json().user).toBeNull();
    // A deleted account is not warned or deleted a second time.
    const count = t.mails.length;
    await run();
    expect(t.mails).toHaveLength(count);
  });

  it('is saved by logging in, and by any visit', async () => {
    const [byLogin, byVisit] = [await newPlayer(), await newPlayer()];
    await overdue(byVisit);
    expect((await byVisit.send('GET', '/api/auth/session')).json().user).not.toBeNull();
    const visited = await row(byVisit);
    expect(visited.inactivityWarnedAt).toBeNull();
    expect(Date.now() - visited.lastActiveAt.getTime()).toBeLessThan(60_000);

    await overdue(byLogin);
    const browser = t.client();
    expect((await browser.send('POST', '/api/auth/login', { email: byLogin.email, password: 'correct horse battery' })).statusCode).toBe(200);
    expect((await row(byLogin)).inactivityWarnedAt).toBeNull();
    await run();
    expect((await row(byLogin)).status).toBe('active');
    expect((await row(byVisit)).status).toBe('active');
  });

  it('is saved by choosing a new password', async () => {
    const player = await newPlayer();
    await overdue(player);
    await t.client().send('POST', '/api/auth/forgot-password', { email: player.email });
    await idle();
    const token = t.tokenFromLastMail(player.email);
    expect((await t.client().send('POST', '/api/auth/reset-password', { token, password: 'another long password' })).statusCode).toBe(204);
    await run();
    expect((await row(player)).status).toBe('active');
  });

  it('keeps an account with a booking still to come, however long ago they logged in', async () => {
    const [player, club] = [await newPlayer(), await createClub(t)];
    expect((await player.send('POST', '/api/bookings', at(club.courtId, 18, { payment: 'club' }))).statusCode).toBe(201);
    await idle();
    await overdue(player);
    await run();
    expect((await row(player)).status).toBe('active');
  });

  it('leaves clubs, admins and suspended players alone', async () => {
    const club = await createClub(t);
    const clubId = (await club.user()).id as string;
    const suspended = await newPlayer();
    await setUsed(suspended, { status: 'suspended', lastActiveAt: daysAgo(3 * YEAR + 1) });
    await t.db.update(users).set({ lastActiveAt: daysAgo(3 * YEAR + 1) }).where(eq(users.id, clubId));
    await run();
    expect((await row(suspended)).inactivityWarnedAt).toBeNull();
    const [clubUser] = await t.db.select().from(users).where(eq(users.id, clubId));
    expect(clubUser!.inactivityWarnedAt).toBeNull();
  });
});
