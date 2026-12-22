<script setup lang="ts">
import { shareOf, type Match, type PaymentOutcome } from '@bookpadel/shared';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { bookingApi } from '@/api/bookings.ts';
import { matchApi } from '@/api/social.ts';
import AddToCalendar from '@/components/booking/AddToCalendar.vue';
import LoadState from '@/components/LoadState.vue';
import InviteDialog from '@/components/match/InviteDialog.vue';
import MatchInvoices from '@/components/match/MatchInvoices.vue';
import MatchPlayers from '@/components/match/MatchPlayers.vue';
import MatchResult from '@/components/match/MatchResult.vue';
import PaymentDetails from '@/components/match/PaymentDetails.vue';
import PaymentDue from '@/components/match/PaymentDue.vue';
import PendingPayment from '@/components/match/PendingPayment.vue';
import PublishDialog from '@/components/match/PublishDialog.vue';
import Skel from '@/components/Skel.vue';
import PlayerLine from '@/components/social/PlayerLine.vue';
import { useAction } from '@/composables/useAction.ts';
import { useFormat } from '@/composables/useFormat.ts';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';
import { useLive } from '@/composables/useLive.ts';
import { usePaymentReturn } from '@/composables/usePaymentReturn.ts';
import { useSessionStore } from '@/stores/session.ts';
import { useToastStore } from '@/stores/toast.ts';
import { usePersonName } from '@/composables/usePersonName.ts';

const props = defineProps<{ id: string }>();
const { t, n } = useI18n();
const router = useRouter();
const session = useSessionStore();
const { day, dayParts, moment, playing, price } = useFormat();
const { pending, run } = useAction();
const { data: match, failed, load, set } = useKeyedLoad(() => props.id, bookingApi.get);
useLive('match', (id) => {
  if (id === props.id) void load();
});
useLive('resync', () => void load());

const now = ref(new Date());
const state = computed(() => {
  if (!match.value || match.value.status === 'cancelled') return 'cancelled';
  if (match.value.status === 'pending' || match.value.status === 'expired') return match.value.status;
  const endsAt = new Date(match.value.startsAt).getTime() + match.value.duration * 60_000;
  return endsAt <= now.value.getTime() ? 'finished' : 'confirmed';
});
const stateText = {
  confirmed: 'bookings.confirmed',
  finished: 'bookings.finished',
  cancelled: 'bookings.cancelled',
  pending: 'pay.waiting',
  expired: 'pay.expired',
} as const;
const isBooked = computed(() => state.value !== 'pending' && state.value !== 'expired');
/** Something to pay that should not be overlooked. */
const isDue = computed(() => {
  const payment = match.value?.payment;
  return !!payment && (payment.myShare > 0 || (payment.state === 'overdue' && payment.rest > 0));
});
const isUpcoming = computed(() => match.value?.status === 'confirmed' && new Date(match.value.startsAt) > now.value);
const canChange = computed(() => isUpcoming.value && !!match.value?.isOrganiser);
const isFree = computed(() => !!match.value && new Date(match.value.freeCancelUntil) > now.value);
const organiser = computed(() => match.value?.players.find((entry) => entry.isOrganiser)?.player);

const levels = computed(() => {
  const { levelMin, levelMax } = match.value ?? { levelMin: null, levelMax: null };
  if (levelMin === null && levelMax === null) return t('match.anyLevel');
  const format = (level: number) => n(level, { minimumFractionDigits: 1 });
  return t('match.openLevels', { min: format(levelMin ?? 1), max: format(levelMax ?? 7) });
});
const cancelledText = computed(() => {
  if (match.value?.cancelledBy === 'club') return t('bookings.cancelledByClub');
  return t(match.value?.isOrganiser ? 'bookings.cancelledByPlayer' : 'bookings.cancelledByOrganiser');
});
/** More people with an account, who can be invited again. */
const hasGroup = computed(
  () =>
    match.value?.myStatus === 'joined' &&
    match.value.players.filter((entry) => entry.status === 'joined' && entry.player).length > 1,
);

const cancelMoney = computed(() => {
  const payment = match.value?.payment;
  if (!payment || payment.mode === 'club') return t(isFree.value ? 'bookings.cancelFree' : 'bookings.cancelLate');
  if (isFree.value) return t('pay.cancelFree');
  const isCollected = payment.state === 'open' && payment.outstanding > 0;
  return isCollected ? t('pay.cancelLateRest', { rest: price(payment.outstanding) }) : t('pay.cancelLate');
});
const leaveMoney = computed(() => {
  const current = match.value;
  const hasPaid = current?.players.some((entry) => entry.player?.id === session.user?.id && entry.hasPaid);
  if (!current || !hasPaid) return '';
  const isReturned = current.payment.state === 'open' && new Date(current.payment.dueAt!) > now.value;
  const amount = price(shareOf(current.price ?? 0, current.capacity));
  return isReturned ? t('pay.leaveRefund', { amount }) : t('pay.leaveNoRefund');
});

const toast = useToastStore();
/** About this person's payment: a confirmed match says nothing about it. */
function announce(payment: PaymentOutcome | null) {
  if (!payment) return;
  const amount = price(payment.amount);
  if (payment.status === 'paid') toast.show(t('pay.done'));
  else if (payment.status === 'late') toast.show(t('notifications.types.payment_late', { amount }));
  else if (payment.status === 'returned') toast.show(t('pay.refunded', { amount }));
}
function onHoldEnded(updated: Match, payment: PaymentOutcome | null) {
  set(updated);
  announce(payment);
}
const { checking } = usePaymentReturn(() => props.id, set, announce);

/** People who paid online can have an invoice. */
const hasPaid = computed(() => {
  const current = match.value;
  if (!current || current.payment.mode === 'club' || !isBooked.value) return false;
  return current.isOrganiser || current.players.some((entry) => entry.player?.id === session.user?.id && entry.hasPaid);
});

const dialog = ref<'invite' | 'publish' | 'cancel' | 'leave' | null>(null);
const dialogOpen = computed({
  get: () => dialog.value !== null,
  set: (open) => {
    if (!open) dialog.value = null;
  },
});
function ask(which: 'cancel' | 'leave') {
  now.value = new Date();
  dialog.value = which;
}

/** Shows what is true now, also when it failed because someone was faster. */
async function change(action: () => Promise<Match>, done: string) {
  if (!(await run(async () => set(await action()), done))) await load();
}
async function decline() {
  if (await run(() => matchApi.decline(props.id), t('match.declinedToast'))) await router.push({ name: 'bookings' });
}
async function leave(done: string) {
  if (await run(() => matchApi.leave(props.id), done)) await router.push({ name: 'bookings' });
  dialog.value = null;
}
async function cancel() {
  await change(() => bookingApi.cancel(props.id), t('bookings.cancelDone'));
  dialog.value = null;
}
const { firstNameOf } = usePersonName();
</script>

<template>
  <div class="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
    <RouterLink :to="{ name: 'bookings' }" class="link">{{ $t('bookings.back') }}</RouterLink>
    <LoadState v-if="!match" :failed="failed" class="mt-5" @retry="load">
      <section class="ticket mt-0!">
        <p class="state font-semibold"><Skel width="6em" /></p>
        <h1><Skel width="4.5em" /><span class="separator"> </span><span class="rest"><Skel width="6.5em" /></span></h1>
        <p class="hours"><Skel width="6em" /></p>
      </section>
      <div class="columns">
        <section>
          <h2><Skel width="5em" /></h2>
          <div class="mt-2"><PlayerLine v-for="row in 4" :key="row" :player="null" /></div>
          <div class="mt-5 flex flex-wrap gap-2"><Skel v-for="button in 3" :key="button" width="160px" height="44px" /></div>
        </section>
        <section>
          <dl>
            <template v-for="(lines, index) in [3, 2, 2, 1]" :key="index">
              <dt><Skel width="5em" /></dt>
              <dd><span v-for="line in lines" :key="line" class="block"><Skel :width="`${12 - line * 2}em`" /></span></dd>
            </template>
          </dl>
        </section>
      </div>
    </LoadState>
    <template v-else>
      <section class="ticket" :class="state">
        <p class="state font-semibold" :class="{ long: isUpcoming && match.visibility === 'open' }">
          {{ $t(stateText[state]) }}<template v-if="isUpcoming && match.visibility === 'open'"> · {{ $t('match.open') }} · {{ levels }}</template>
        </p>
        <!-- The label keeps the comma that narrow screens hide, for screen readers. -->
        <h1 :aria-label="day(match.date)">
          {{ dayParts(match.date).weekday }}<span class="separator">{{ dayParts(match.date).separator }}</span><span class="rest">{{ dayParts(match.date).rest }}</span>
        </h1>
        <p class="hours">{{ playing(match.start, match.duration) }}</p>
      </section>
      <p v-if="match.cancelledBy" class="mt-5 text-lg">
        {{ cancelledText }}
        <span v-if="match.cancelReason" class="block wrap-anywhere text-muted">{{ $t('club.overview.reason', { note: match.cancelReason }) }}</span>
      </p>

      <section v-if="isUpcoming && match.myStatus !== 'joined'" class="answer">
        <template v-if="match.myStatus === 'invited'">
          <p class="text-lg font-semibold">{{ $t('match.inviteTitle', { name: firstNameOf(organiser) }) }}</p>
          <p v-if="match.freeSpots === 0" class="mt-1 text-muted">{{ $t('match.inviteFull') }}</p>
          <div class="mt-3 flex flex-wrap gap-2">
            <v-btn color="secondary" size="large" :disabled="match.freeSpots === 0" :loading="pending" @click="change(() => matchApi.accept(id), $t('match.joinedToast'))">{{ $t('match.accept') }}</v-btn>
            <v-btn variant="text" size="large" :disabled="pending" @click="decline">{{ $t('match.decline') }}</v-btn>
          </div>
        </template>
        <template v-else-if="match.myStatus === 'requested'">
          <p>{{ $t('match.asked') }}</p>
          <v-btn variant="outlined" color="primary" class="mt-3" :loading="pending" @click="leave($t('match.withdrawn'))">{{ $t('match.withdraw') }}</v-btn>
        </template>
        <template v-else-if="match.freeSpots > 0">
          <v-btn color="secondary" size="large" :loading="pending" @click="change(() => matchApi.join(id), $t(match.joinMode === 'request' ? 'match.askedToast' : 'match.joinedToast'))">
            {{ $t(match.joinMode === 'request' ? 'match.askToJoin' : 'match.join') }}
          </v-btn>
          <p v-if="match.joinMode === 'request'" class="mt-2 text-muted">{{ $t('match.askHint') }}</p>
        </template>
        <p v-else>{{ $t('errors.match_full') }}</p>
      </section>

      <PendingPayment v-if="match.status === 'pending'" :match="match" :checking="checking" class="answer" @changed="onHoldEnded" />
      <section v-else-if="checking" class="answer">
        <p class="text-lg font-semibold" role="status">{{ $t('pay.checking') }}</p>
      </section>
      <section v-else-if="match.status === 'expired'" class="answer">
        <p v-if="match.payment.refundFailed > 0">{{ $t('pay.refundFailed', { amount: price(match.payment.refundFailed) }) }}</p>
        <p v-else-if="match.payment.refunded > 0">{{ $t('notifications.types.payment_late', { amount: price(match.payment.refunded) }) }}</p>
        <p v-else>{{ $t('pay.expiredText') }}</p>
        <v-btn :to="{ name: 'club-page', params: { id: match.club.id }, query: { date: match.date } }" color="primary" size="large" class="mt-3">{{ $t('pay.tryAgain') }}</v-btn>
      </section>
      <PaymentDue v-else-if="isDue" :match="match" class="answer" />

      <MatchResult v-if="isBooked" :match="match" @changed="set" />

      <div class="columns">
        <section v-if="isBooked">
          <h2>{{ $t('match.players') }}</h2>
          <MatchPlayers :match="match" :can-change="canChange" class="mt-2" @changed="set" />
          <div class="buttons mt-5">
            <v-btn v-if="canChange" color="primary" @click="dialog = 'invite'">{{ $t('invite.button') }}</v-btn>
            <v-btn v-if="canChange && (match.freeSpots > 0 || match.visibility === 'open')" variant="outlined" color="primary" @click="dialog = 'publish'">
              {{ $t(match.visibility === 'open' ? 'publish.edit' : 'publish.button') }}
            </v-btn>
            <v-btn v-if="match.conversationId" :to="{ name: 'conversation', params: { id: match.conversationId } }" variant="outlined" color="primary">
              {{ $t('match.chat') }}
            </v-btn>
          </div>
        </section>
        <section>
          <dl>
            <dt>{{ $t('bookings.where') }}</dt>
            <dd>
              <RouterLink :to="{ name: 'club-page', params: { id: match.club.id } }" class="link">{{ match.club.name }}</RouterLink>
              <br />{{ match.club.address }}, {{ match.club.city }}<br />{{ match.club.phone }}
            </dd>
            <dt>{{ $t('bookings.court') }}</dt>
            <dd>
              {{ match.court.name }}<br />
              <span class="text-muted">{{ $t(`court.type.${match.court.type}`) }} · {{ $t(`court.environment.${match.court.environment}`) }}</span>
            </dd>
            <dt>{{ $t('pay.label') }}</dt>
            <dd><PaymentDetails :match="match" :checking="checking" /></dd>
            <template v-if="canChange">
              <dt>{{ $t('bookings.cancelUntil') }}</dt>
              <dd>{{ moment(match.freeCancelUntil, match.club.timezone) }}</dd>
            </template>
            <template v-if="hasPaid">
              <dt>{{ $t('billing.title') }}</dt>
              <dd><MatchInvoices :match="match" /></dd>
            </template>
          </dl>
          <div class="buttons">
            <AddToCalendar v-if="isUpcoming && match.myStatus === 'joined'" :match="match" />
            <v-btn v-if="canChange" variant="outlined" color="error" @click="ask('cancel')">{{ $t('bookings.cancel') }}</v-btn>
            <v-btn v-else-if="isUpcoming && match.myStatus === 'joined'" variant="outlined" color="error" @click="ask('leave')">{{ $t('match.leave') }}</v-btn>
            <v-btn v-else-if="!isUpcoming && isBooked" :to="{ name: 'club-page', params: { id: match.club.id }, query: hasGroup ? { with: match.id } : {} }" color="primary">
              {{ $t(hasGroup ? 'match.again' : 'bookings.again') }}
            </v-btn>
          </div>
        </section>
      </div>

      <v-dialog v-model="dialogOpen" :max-width="dialog === 'invite' ? 560 : 460" scrollable>
        <InviteDialog v-if="dialog === 'invite'" :match="match" @close="dialog = null" @changed="set" />
        <PublishDialog v-else-if="dialog === 'publish'" :match="match" @close="dialog = null" @changed="set" />
        <v-card v-else-if="dialog === 'leave'" :title="$t('match.leaveTitle')" :text="`${$t('match.leaveText')} ${leaveMoney}`">
          <v-card-actions>
            <v-spacer />
            <v-btn variant="text" @click="dialog = null">{{ $t('match.stay') }}</v-btn>
            <v-btn variant="flat" color="error" :loading="pending" @click="leave($t('match.left'))">{{ $t('match.leave') }}</v-btn>
          </v-card-actions>
        </v-card>
        <v-card v-else-if="dialog === 'cancel'" :title="$t('bookings.cancelTitle')" :text="cancelMoney">
          <v-card-actions>
            <v-spacer />
            <v-btn variant="text" @click="dialog = null">{{ $t('bookings.keep') }}</v-btn>
            <v-btn variant="flat" color="error" :loading="pending" @click="cancel">{{ $t('bookings.cancel') }}</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>
    </template>
  </div>
</template>

<style scoped>
.ticket {
  margin-top: 20px;
  padding: 24px;
  border-radius: var(--radius-lg);
  background: var(--c-brand);
  color: var(--c-on-brand);
}
.ticket {
  container-type: inline-size;
}
.ticket h1 {
  margin-top: 8px;
  color: inherit;
}
/*
 * The longest dates need almost 15 times the heading's size, more than a phone has: there the
 * weekday always gets a line of its own, in the placeholder too, so the page does not jump
 * when a long date replaces it. Wider, every date fits on one line.
 */
/*
 * The state line of an open match, "Confirmată · Meci deschis · Nivel 2,5–4,5", needs up to 22
 * times its size: on narrow phones it gets smaller rather than wrap, and its height stays that of
 * the placeholder's line.
 */
.ticket .state {
  line-height: 1.5rem;
}
.ticket .state.long {
  font-size: min(1rem, calc(100cqi / 22));
}
.ticket .separator {
  display: none;
}
.ticket .rest {
  display: block;
}
@container (min-width: 480px) {
  .ticket .separator {
    display: inline;
  }
  .ticket .rest {
    display: inline;
  }
}
.ticket h1::first-letter {
  text-transform: uppercase;
}
.hours {
  margin-top: 4px;
  color: inherit;
  font-size: clamp(2rem, 1.2rem + 4vw, 3.25rem);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.03em;
  line-height: 1.1;
}
.cancelled,

.finished,
.expired {
  background: var(--c-neutral-fill);
  color: var(--c-on-neutral-fill);
}
.cancelled .hours {
  color: inherit;
  text-decoration: line-through;
}
.answer {
  margin-top: 16px;
  padding: 24px;
  border-radius: var(--radius-lg);
  background: var(--c-surface-raised);
}
.columns {
  display: grid;
  gap: 16px;
  margin-top: 16px;
}
/* Players, and the details: a tile each. The placeholder has the same two. */
.columns > * {
  min-width: 0;
  padding: 24px;
  border-radius: var(--radius-lg);
  background: var(--c-surface);
}
@media (min-width: 860px) {
  .columns {
    grid-template-columns: 1.2fr 1fr;
    align-items: start;
  }
}
dl {
  display: grid;
  grid-template-columns: minmax(90px, max-content) 1fr;
  gap: 16px 24px;
  align-content: start;
  margin: 0 0 28px;
}
dt {
  max-width: 150px;
  color: var(--c-text-muted);
}
dd {
  margin: 0;
  overflow-wrap: anywhere;
}
/* Phones: an even grid; an odd last button takes the whole row. */
.buttons {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.buttons > :last-child:nth-child(odd) {
  grid-column: 1 / -1;
}
@media (min-width: 640px) {
  .buttons {
    display: flex;
    flex-wrap: wrap;
  }
}
/* Narrow phones: each label above its value, so addresses get the whole width. */
@media (max-width: 479px) {
  dl {
    grid-template-columns: 1fr;
    row-gap: 2px;
  }
  dt {
    max-width: none;
  }
  dd:not(:last-child) {
    margin-bottom: 14px;
  }
}
</style>
