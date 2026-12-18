import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { accountDeletions, bookings, refunds } from '../src/db/schema.ts';
import { at, createClub } from './club-helpers.ts';
import { startFakeStripe } from './fake-stripe.ts';
import { createTestApp, PASSWORD, type TestApp } from './helpers.ts';

let t: TestApp;
let stripe: Awaited<ReturnType<typeof startFakeStripe>>;
beforeAll(async () => {
  stripe = await startFakeStripe();
  t = await createTestApp({ STRIPE_SECRET_KEY: 'sk_test_fake', STRIPE_API_URL: stripe.url });
});
afterAll(async () => {
  await t.close();
  stripe.close();
});
beforeEach(() => stripe.reset());

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
const idle = () => t.app.background.idle();

async function deletedWithSavedCard(isLate = false) {
  const club = await createClub(t, {}, true);
  const player = await t.register({ firstName: 'Sters', lastName: 'Card' });
  const { booking, checkoutUrl } = (await player.send('POST', '/api/bookings', at(club.courtId, 18, { payment: 'split' }))).json();
  expect(stripe.payPage(checkoutUrl)).toBe(true);
  await player.send('POST', `/api/bookings/${booking.id}/refresh-payment`);
  await idle();
  const [saved] = await t.db.select().from(bookings).where(eq(bookings.id, booking.id));
  expect(saved!.customerId).toMatch(/^cus_/);
  if (isLate) await t.db.update(bookings).set({ freeCancelUntil: ago(1) }).where(eq(bookings.id, booking.id));

  const userId = (await player.user()).id as string;
  const { version } = (await player.send('GET', '/api/me/deletion')).json();
  const sent = await player.send('POST', '/api/me/deletion', { password: PASSWORD, version, deleteMessages: false });
  expect(sent.statusCode).toBe(204);
  await idle();
  return {
    id: booking.id as string,
    customerId: saved!.customerId,
    account: () => stripe.intents.find((intent) => intent.customer === saved!.customerId)!.account,
    booking: async () => (await t.db.select().from(bookings).where(eq(bookings.id, booking.id)))[0]!,
    job: async () => (await t.db.select().from(accountDeletions).where(eq(accountDeletions.userId, userId)))[0]!,
    async later() {
      await t.db.update(accountDeletions).set({ deletedAt: ago(3), nextStepAt: ago(1) }).where(eq(accountDeletions.userId, userId));
      await t.app.deletion.tick();
      await idle();
    },
  };
}

it('deletes the customer on the club’s account once the money settled', async () => {
  const gone = await deletedWithSavedCard();
  expect(stripe.deletedCustomers).toEqual([]);
  await gone.later();
  expect(stripe.deletedCustomers).toEqual([{ id: gone.customerId, account: gone.account() }]);
  expect(await gone.booking()).toMatchObject({ customerId: null, cardId: null, paymentState: 'settled' });
  expect((await gone.job()).completedAt).not.toBeNull();
});

it('charges what is owed before the card goes', async () => {
  const gone = await deletedWithSavedCard(true);
  await t.app.payments.tick();
  await idle();
  await gone.later();
  const charged = stripe.intents.filter((intent) => intent.customer === gone.customerId && intent.metadata.bookingId === gone.id);
  expect(charged).toMatchObject([{ amount: 18_000, status: 'succeeded' }]);
  expect(stripe.deletedCustomers).toHaveLength(1);
});

it('keeps the card while a charge has no end', async () => {
  stripe.behaviour.charge = 'processing';
  const gone = await deletedWithSavedCard(true);
  await t.app.payments.tick();
  await idle();
  await gone.later();
  expect(stripe.deletedCustomers).toEqual([]);
  expect((await gone.booking()).customerId).toBe(gone.customerId);
  expect((await gone.job()).completedAt).toBeNull();
});

it('waits for a refund that is still on its way', async () => {
  const gone = await deletedWithSavedCard();
  await t.db.update(refunds).set({ status: 'pending', nextAttemptAt: new Date(Date.now() + 3_600_000) });
  await gone.later();
  expect(stripe.deletedCustomers).toEqual([]);
  await t.db.update(refunds).set({ status: 'done' });
  await gone.later();
  expect(stripe.deletedCustomers).toHaveLength(1);
});

it('tries again when the key may not delete customers', async () => {
  const gone = await deletedWithSavedCard();
  stripe.behaviour.customers = 'forbidden';
  await gone.later();
  expect((await gone.job())).toMatchObject({ completedAt: null, attempts: 1 });
  expect((await gone.booking()).customerId).toBe(gone.customerId);
  stripe.behaviour.customers = 'ok';
  await gone.later();
  expect((await gone.job()).completedAt).not.toBeNull();
});

it('is content with a customer that is gone already', async () => {
  const gone = await deletedWithSavedCard();
  stripe.behaviour.customers = 'missing';
  await gone.later();
  expect((await gone.job()).completedAt).not.toBeNull();
});
