<script setup lang="ts">
import {
  COURT_TYPES,
  daysBetween,
  formatTime,
  matchCapacity,
  organiserShareOf,
  paymentDueAt,
  paymentOptions,
  SLOT_MINUTES,
  toMoment,
  WEEKDAYS,
  weekdayOf,
  type AppNotification,
  type AvailabilityResponse,
  type PublicClub,
} from '@bookpadel/shared';
import { mdiBellOutline, mdiClose } from '@mdi/js';
import { computed, ref, shallowRef, useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { bookingApi } from '@/api/bookings.ts';
import BillingChoice from '@/components/billing/BillingChoice.vue';
import PaymentChoice from '@/components/booking/PaymentChoice.vue';
import CourtMark from '@/components/CourtMark.vue';
import LoadState from '@/components/LoadState.vue';
import LoadStatus from '@/components/LoadStatus.vue';
import Skel from '@/components/Skel.vue';
import { useAction } from '@/composables/useAction.ts';
import { useFormat } from '@/composables/useFormat.ts';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';
import { useLive } from '@/composables/useLive.ts';
import { useToday } from '@/composables/useToday.ts';
import { useBillingStore } from '@/stores/billing.ts';
import { useWaitlistStore } from '@/stores/waitlist.ts';
import { useLiveStore } from '@/stores/live.ts';
import { useSessionStore } from '@/stores/session.ts';
import DateStrip from './DateStrip.vue';

const props = defineProps<{ club: PublicClub }>();
const route = useRoute();
const router = useRouter();
const session = useSessionStore();
const live = useLiveStore();
const billing = useBillingStore();
const waitlist = useWaitlistStore();
const { t } = useI18n();
const { day, moment, playing, price } = useFormat();
const { pending, run, leaveTo } = useAction();
const name = useId();

const today = useToday(props.club.timezone);
if (session.user?.role === 'player') void waitlist.load();

// The choices live in the address, so they survive logging in and can be shared.
const query = (key: string) => {
  const value = route.query[key];
  return typeof value === 'string' ? value : undefined;
};
const choose = (changes: Record<string, string | undefined>) =>
  void router.replace({ query: { ...route.query, ...changes } });

const date = computed({
  get() {
    const wanted = query('date') ?? '';
    const ahead = /^\d{4}-\d{2}-\d{2}$/.test(wanted) ? daysBetween(today.value, wanted) : -1;
    return ahead >= 0 && ahead <= props.club.bookingWindowDays ? wanted : today.value;
  },
  set: (value) => choose({ date: value }),
});
const duration = computed({
  get() {
    const wanted = props.club.durations.find((minutes) => String(minutes) === query('duration'));
    return wanted ?? props.club.durations.find((minutes) => minutes === 90) ?? props.club.durations[0]!;
  },
  set: (value) => choose({ duration: String(value) }),
});
const types = computed(() => COURT_TYPES.filter((item) => props.club.courts.some((court) => court.type === item)));
const type = computed({
  get: () => types.value.find((item) => item === query('type')) ?? (types.value.length === 1 ? types.value[0]! : ''),
  set: (value) => choose({ type: value || undefined }),
});

const { data: availability, failed, load } = useKeyedLoad(
  () => date.value,
  (wanted) => bookingApi.availability(props.club.id, wanted),
);
/** A court that was just given back at a time this player waits for, while they are looking at the club. */
const freed = ref<{ date: string; start: number }>();
useLive('notification', (notification: AppNotification) => {
  const { waitlist: time } = notification;
  if (notification.type !== 'waitlist_free' || !time || time.clubId !== props.club.id) return;
  freed.value = { date: time.date, start: time.start };
  void load();
});
const isFreed = (tileStart: number) => freed.value?.date === date.value && freed.value.start === tileStart;

/**
 * The latest answer, kept while the next one loads: the chosen courts stay in
 * place, dimmed, instead of disappearing and coming back.
 */
const settled = shallowRef<AvailabilityResponse>();
watch(
  availability,
  (value) => {
    if (value) settled.value = value;
  },
  { immediate: true, flush: 'sync' },
);

/** Free courts by start time, for the chosen length and court type. */
function freeByStart(day: AvailabilityResponse | undefined) {
  const found = new Map<number, { courtId: string; price: number }[]>();
  const wanted = new Set(props.club.courts.filter((c) => !type.value || c.type === type.value).map((c) => c.id));
  for (const { courtId, starts } of day?.courts ?? []) {
    if (!wanted.has(courtId)) continue;
    for (const { start, options } of starts) {
      const option = options.find((item) => item.duration === duration.value);
      if (option) found.set(start, [...(found.get(start) ?? []), { courtId, price: option.price }]);
    }
  }
  return found;
}

/** Starts with no free court at all, for the chosen length: a player can wait for these. */
const waitableIn = (day: AvailabilityResponse | undefined) =>
  new Set(day?.full.filter((item) => item.duration === duration.value).map((item) => item.start));

// Every hour the club is open gets a tile, free or not. Opening hours are known
// without waiting, so the grid is complete at once and keeps its size from day
// to day; only prices and what is taken are filled in.
const openStarts = (weekday: number) =>
  props.club.hours
    .filter((interval) => interval.weekday === weekday)
    .flatMap(({ start, end }) => Array.from({ length: (end - start) / SLOT_MINUTES }, (_, i) => start + i * SLOT_MINUTES))
    .sort((a, b) => a - b);
const isClosed = computed(
  () =>
    openStarts(weekdayOf(date.value)).length === 0 ||
    props.club.closures.some((closure) => closure.startDate <= date.value && date.value <= closure.endDate),
);
const tiles = computed(() => {
  if (isClosed.value) return [];
  const free = freeByStart(availability.value);
  const full = waitableIn(availability.value);
  return openStarts(weekdayOf(date.value)).map((start) => {
    const courts = free.get(start);
    // A full time can be waited for, if the club prices it.
    return { start, from: courts ? Math.min(...courts.map((court) => court.price)) : null, waits: !courts && full.has(start) };
  });
});
/** Invisible tiles that make shorter days as tall as the longest one. */
// Keeps the height steady between open days. A closed day shows a short notice instead.
const fillers = computed(() =>
  isClosed.value ? 0 : Math.max(0, ...WEEKDAYS.map((day) => openStarts(day).length)) - tiles.value.length,
);
const isFull = computed(() => !!availability.value && tiles.value.every((tile) => tile.from === null));
const hasWaitable = computed(() => tiles.value.some((tile) => tile.waits));

const free = computed(() => freeByStart(settled.value));
const waitStarts = computed(() => waitableIn(settled.value));
const start = computed({
  get: () => [...free.value.keys(), ...waitStarts.value].find((item) => String(item) === query('start')) ?? null,
  set: (value) => {
    choose({ start: String(value) });
  },
});
/** The chosen time is full, and the player can ask to be told when a court is free. */
const isWaitable = computed(() => start.value !== null && !free.value.has(start.value) && waitStarts.value.has(start.value));
const waitEntry = computed(() =>
  settled.value && start.value !== null ? waitlist.find(props.club.id, settled.value.date, start.value, duration.value) : undefined,
);
async function wait() {
  if (!settled.value || start.value === null) return;
  const done = await run(
    () => waitlist.join({ clubId: props.club.id, date: settled.value!.date, start: start.value!, duration: duration.value }),
    t('waitlist.joined'),
  );
  // A court was free after all, or the time is gone: show what is true now.
  if (!done) await load();
}
async function stopWaiting() {
  const entry = waitEntry.value;
  if (entry) await run(() => waitlist.leave(entry.id), t('waitlist.left'));
}
const freeCourts = computed(() => {
  const courts = start.value === null ? [] : (free.value.get(start.value) ?? []);
  return courts.map((item) => ({ ...item, court: props.club.courts.find((c) => c.id === item.courtId)! }));
});
// With a single free court there is nothing to choose.
const courtId = computed({
  get: () => {
    const wanted = freeCourts.value.find((item) => item.courtId === query('court'))?.courtId;
    return wanted ?? (freeCourts.value.length === 1 ? freeCourts.value[0]!.courtId : null);
  },
  set: (value) => choose({ court: value ?? undefined }),
});

const selection = computed(() => {
  const chosen = freeCourts.value.find((item) => item.courtId === courtId.value);
  if (!chosen || start.value === null || !settled.value) return null;
  const { date: bookedDate } = settled.value;
  const startsAt = toMoment(bookedDate, start.value, props.club.timezone)!;
  const freeUntil = new Date(startsAt.getTime() - props.club.cancellationHours * 3_600_000);
  const now = new Date();
  return {
    ...chosen,
    date: bookedDate,
    start: start.value,
    freeUntil: freeUntil > now ? freeUntil.toISOString() : null,
    dueAt: paymentDueAt(freeUntil, startsAt, now).toISOString(),
    capacity: matchCapacity(chosen.court.type),
  };
});

/** The people of an earlier match, when booking again with the same group. */
const group = ref<string[]>();
const earlierId = query('with');
if (earlierId && session.user?.role === 'player') {
  bookingApi
    .get(earlierId)
    .then((match) => {
      const others = match.players.flatMap((entry) =>
        entry.status === 'joined' && entry.player?.firstName && entry.player.id !== session.user?.id ? entry.player.firstName : [],
      );
      if (match.myStatus === 'joined' && others.length > 0) group.value = others;
    })
    .catch(() => {});
}

const payOptions = computed(() =>
  selection.value
    ? paymentOptions({ price: selection.value.price, capacity: selection.value.capacity, ...props.club.accepts })
    : [],
);
/** What was picked, as long as the chosen court and time allow it. */
const payment = computed({
  get: () => payOptions.value.find((mode) => mode === query('pay')) ?? payOptions.value[0],
  set: (mode) => choose({ pay: mode }),
});
const amountNow = computed(() => {
  if (!selection.value || payment.value === 'club') return 0;
  const { price: total, capacity } = selection.value;
  return payment.value === 'split' ? organiserShareOf(total, capacity) : total;
});

const paysOnline = computed(() => !!payment.value && payment.value !== 'club' && session.user?.role === 'player');

async function book() {
  const chosen = selection.value;
  const how = payment.value;
  if (!chosen || !how) return;
  const done = await run(async () => {
    const { booking, checkoutUrl } = await bookingApi.create({
      courtId: chosen.courtId,
      date: chosen.date,
      start: chosen.start,
      duration: duration.value,
      expectedPrice: chosen.price,
      payment: how,
      billTo: billing.billTo,
      inviteFrom: group.value ? earlierId : undefined,
    });
    if (checkoutUrl) leaveTo(checkoutUrl);
    else await router.push({ name: 'booking', params: { id: booking.id } });
  }, t(how === 'club' ? 'book.done' : 'pay.checking'));
  // Someone was faster or the price changed: show what is true now.
  if (!done) await load();
}
</script>

<template>
  <div class="panel">
    <div class="flex min-w-0 flex-col gap-6">
      <DateStrip v-model="date" :from="today" :days="club.bookingWindowDays" />

      <div class="flex flex-col gap-x-10 gap-y-6 sm:flex-row">
        <fieldset>
          <legend class="mb-2 font-semibold">{{ $t('book.duration') }}</legend>
          <div class="flex gap-2">
            <label v-for="minutes in club.durations" :key="minutes" class="choice min-w-16 items-center">
              <input v-model="duration" type="radio" :name="`${name}-duration`" :value="minutes" class="visually-hidden" />
              <strong>{{ $t(`duration.${minutes}`) }}</strong>
            </label>
          </div>
        </fieldset>
        <label>
          <span class="mb-2 block font-semibold">{{ $t('search.type') }}</span>
          <select v-model="type" class="select h-12!">
            <option v-if="types.length > 1" value="">{{ $t('search.anyType') }}</option>
            <option v-for="option in types" :key="option" :value="option">{{ $t(`court.type.${option}`) }}</option>
          </select>
        </label>
      </div>

      <LoadState v-if="failed && !availability" failed @retry="load" />
      <fieldset v-else :aria-busy="!availability" class="relative">
        <LoadStatus :busy="!availability" />
        <legend class="mb-2 font-semibold">{{ $t('book.time') }}</legend>
        <p v-if="isClosed" class="closed">{{ $t('book.closedDay') }}</p>
        <div class="times">
          <label v-for="tile in tiles" :key="tile.start" class="choice items-center px-1!" :class="{ taken: availability && tile.from === null && !tile.waits, waits: tile.waits, freed: tile.from !== null && isFreed(tile.start) }">
            <input v-model="start" type="radio" :name="`${name}-start`" :value="tile.start" :disabled="tile.from === null && !tile.waits" class="visually-hidden" />
            <strong>{{ formatTime(tile.start) }}</strong>
            <span class="text-xs">
              <Skel v-if="!availability" width="3.5em" />
              <template v-else-if="tile.from !== null">{{ price(tile.from) }}</template>
              <template v-else-if="tile.waits"><v-icon :icon="mdiBellOutline" size="16" aria-hidden="true" /><span class="visually-hidden">{{ $t('waitlist.tile') }}</span></template>
              <template v-else><span aria-hidden="true">–</span><span class="visually-hidden">{{ $t('book.unavailable') }}</span></template>
            </span>
          </label>
          <div v-for="filler in fillers" :key="-filler" class="choice invisible" aria-hidden="true"><strong>0</strong><span class="text-xs">0</span></div>
        </div>
      </fieldset>
    </div>

    <!-- On phones the courts and the summary rise from the bottom once a time is picked. -->
    <div v-if="start !== null" class="scrim" aria-hidden="true" @click="choose({ start: undefined })" />
    <div
      class="side"
      :class="{ stale: start !== null && !availability, sheet: start !== null }"
      :inert="!availability"
      aria-live="polite"
      @keydown.esc="choose({ start: undefined })"
    >
      <span v-if="start !== null" class="grip" aria-hidden="true" />
      <v-btn v-if="start !== null" class="close" :icon="mdiClose" variant="text" :aria-label="$t('common.close')" @click="choose({ start: undefined })" />
      <template v-if="!settled && query('start')">
        <p class="mb-2"><Skel width="5em" /></p>
        <Skel v-for="row in 2" :key="row" height="64px" class="mb-2" />
      </template>
      <!-- Room for two lines: on phones the longer message wraps, and the page below must not move. -->
      <p v-else-if="start === null" class="min-h-12 text-muted">{{ $t(isClosed ? 'book.otherDay' : isFull ? (hasWaitable ? 'waitlist.pickFull' : 'book.noTimes') : hasWaitable ? 'waitlist.pickBell' : 'book.pickTime') }}</p>
      <template v-else-if="isWaitable && settled">
        <h2>{{ $t('waitlist.title') }}</h2>
        <p class="mt-2">
          <span class="day">{{ day(settled.date) }}</span>, {{ playing(start!, duration) }}
        </p>
        <p class="mt-3 text-sm text-muted">{{ $t('waitlist.explain') }}</p>
        <div class="mt-4">
          <template v-if="session.user?.role === 'player'">
            <template v-if="waitEntry">
              <p class="mb-3 font-medium">{{ $t('waitlist.waitingNow') }}</p>
              <v-btn variant="outlined" size="large" block :loading="pending" @click="stopWaiting">{{ $t('waitlist.leave') }}</v-btn>
            </template>
            <v-btn v-else color="secondary" size="large" block :loading="pending" @click="wait">{{ $t('waitlist.join') }}</v-btn>
          </template>
          <v-btn v-else-if="!session.user" :to="{ name: 'login', query: { redirect: route.fullPath } }" color="primary" size="large" block>
            {{ $t('book.login') }}
          </v-btn>
          <p v-else class="font-medium">{{ $t('book.playersOnly') }}</p>
        </div>
      </template>
      <template v-else>
        <p v-if="start !== null && isFreed(start)" class="mb-4 font-semibold text-accent" role="status">{{ $t('waitlist.justFreed') }}</p>
        <fieldset>
          <legend class="mb-2 font-semibold">{{ $t('book.court') }}</legend>
          <div class="flex flex-col gap-2">
            <label v-for="item in freeCourts" :key="item.courtId" class="choice flex-row! items-center justify-start! gap-3">
              <input v-model="courtId" type="radio" :name="`${name}-court`" :value="item.courtId" class="visually-hidden" />
              <CourtMark :type="item.court.type" />
              <span class="min-w-0 grow">
                <strong class="block wrap-anywhere">{{ item.court.name }}</strong>
                <span class="text-sm">{{ $t(`court.type.${item.court.type}`) }} · {{ $t(`court.environment.${item.court.environment}`) }}</span>
              </span>
              <strong class="whitespace-nowrap">{{ price(item.price) }}</strong>
            </label>
          </div>
        </fieldset>
        <div v-if="selection" class="mt-6">
          <h2>{{ $t('book.summary') }}</h2>
          <p class="mt-2">
            <span class="day">{{ day(selection.date) }}</span>, {{ playing(selection.start, duration) }}<br />
            {{ selection.court.name }}
          </p>
          <p class="mt-3 text-sm text-muted">
            {{ selection.freeUntil ? $t('book.cancelUntil', { when: moment(selection.freeUntil, club.timezone) }) : $t('book.cancelLate') }}
            {{ $t('pay.noFee') }}
          </p>
          <PaymentChoice
            v-if="payment"
            v-model="payment"
            :options="payOptions"
            :price="selection.price"
            :capacity="selection.capacity"
            :due="moment(selection.dueAt, club.timezone)"
            class="mt-5"
          />
          <p v-else class="mt-5 font-medium">{{ $t('pay.unavailable') }}</p>
          <BillingChoice v-if="paysOnline && !live.counts.overdueBookingId" v-model="billing.billTo" class="mt-5" />
          <p v-if="group" class="mt-3 font-medium">{{ $t('match.againWith', { names: group.join(', ') }) }}</p>
          <div class="mt-4">
            <template v-if="live.counts.overdueBookingId">
              <p class="mb-3 font-medium">{{ $t('errors.payment_overdue') }}</p>
              <v-btn :to="{ name: 'booking', params: { id: live.counts.overdueBookingId } }" color="error" size="large" block>{{ $t('pay.goToOverdue') }}</v-btn>
            </template>
            <v-btn v-else-if="session.user?.role === 'player'" color="secondary" size="large" block :loading="pending" :disabled="!payment || (paysOnline && !billing.isReady)" @click="book">
              {{ $t(payment === 'club' ? 'book.submit' : 'pay.continue') }} · {{ price(payment === 'club' ? selection.price : amountNow) }}
            </v-btn>
            <v-btn v-else-if="!session.user" :to="{ name: 'login', query: { redirect: route.fullPath } }" color="primary" size="large" block>
              {{ $t('book.login') }}
            </v-btn>
            <p v-else class="font-medium">{{ $t('book.playersOnly') }}</p>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.panel {
  display: grid;
  gap: 28px 40px;
}
@media (min-width: 900px) {
  .panel {
    grid-template-columns: 1fr 340px;
  }
}
.times {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(76px, 1fr));
  gap: 8px;
}
.times strong {
  font-variant-numeric: tabular-nums;
}
.taken,
.taken:hover {
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--c-line);
  color: var(--c-text-muted);
  cursor: not-allowed;
}
.taken strong {
  font-weight: 500;
  text-decoration: line-through;
}
/* A court was just given back here: the eye should find it. */
.freed {
  animation: freed 1.4s ease-in-out 3;
}
@keyframes freed {
  0%, 100% { box-shadow: 0 0 0 0 transparent; }
  50% { box-shadow: 0 0 0 5px rgb(var(--v-theme-secondary)); }
}
@media (prefers-reduced-motion: reduce) {
  .freed {
    animation: none;
    box-shadow: 0 0 0 3px rgb(var(--v-theme-secondary));
  }
}
/* Full, but a player can ask to be told when a court is free. */
.waits {
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--c-line-strong);
  color: var(--c-text-muted);
}
.waits strong {
  font-weight: 500;
}
.closed {
  padding: 32px 24px;
  border: 1px dashed var(--c-line-strong);
  border-radius: var(--radius-md);
  color: var(--c-text-muted);
  text-align: center;
}
.side {
  align-self: start;
  padding: 20px;
  border-radius: var(--radius-lg);
  background: var(--c-surface);
}
/* Choices inside the white tile are a step darker than it. */
.side :deep(.choice) {
  background: var(--c-surface-variant);
}
.side :deep(.choice:hover) {
  background: var(--c-surface-strong);
}
.side :deep(.choice:has(:checked)) {
  background: var(--c-brand);
}
.scrim,
.grip,
.close {
  display: none;
}
@media (max-width: 899px) {
  .scrim {
    display: block;
    position: fixed;
    inset: 0;
    z-index: var(--z-sheet);
    background: var(--c-scrim);
  }
  .side.sheet {
    position: fixed;
    inset: auto 0 0 0;
    z-index: var(--z-sheet);
    max-height: 85dvh;
    overflow-y: auto;
    padding: 8px 20px calc(20px + env(safe-area-inset-bottom, 0px));
    border-radius: var(--radius-xl) var(--radius-xl) 0 0;
    background: var(--c-overlay);
    box-shadow: var(--shadow-3);
  }
  .side.sheet .grip {
    display: block;
    width: 40px;
    height: 4px;
    margin: 4px auto 8px;
    border-radius: var(--radius-pill);
    background: var(--c-line-strong);
  }
  .side.sheet .close {
    display: inline-flex;
    position: absolute;
    top: 8px;
    right: 8px;
  }
}
@media (min-width: 900px) {
  /* Stays in view while the hours are scrolled. */
  .side {
    position: sticky;
    top: 96px;
    max-height: calc(100dvh - 120px);
    overflow-y: auto;
  }
}
.day {
  display: inline-block;
}
.day::first-letter {
  text-transform: uppercase;
}
</style>
