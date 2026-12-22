<script setup lang="ts">
import { mdiChevronLeft, mdiChevronRight } from '@mdi/js';
import {
  addDays,
  DAY_MINUTES,
  daysBetween,
  formatTime,
  SLOT_MINUTES,
  weekdayOf,
  type CalendarEntry,
  type CalendarResponse,
  type ClubDetails,
  type Court,
} from '@bookpadel/shared';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { calendarApi } from '@/api/bookings.ts';
import EntryForm from '@/components/club/EntryForm.vue';
import LoadState from '@/components/LoadState.vue';
import LoadStatus from '@/components/LoadStatus.vue';
import Skel from '@/components/Skel.vue';
import { useAction } from '@/composables/useAction.ts';
import { useFormat } from '@/composables/useFormat.ts';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';
import { useToday } from '@/composables/useToday.ts';
import { useToastStore } from '@/stores/toast.ts';
import { usePersonName } from '@/composables/usePersonName.ts';

const props = defineProps<{ club: ClubDetails }>();
const ROW_PX = 30;
const REFRESH_MS = 60_000;

const route = useRoute();
const router = useRouter();
const toast = useToastStore();
const { t } = useI18n();
const { day, playing, price } = useFormat();
const { pending, run } = useAction();

// Moves on at midnight, and so does the calendar unless another day was chosen.
const today = useToday(props.club.timezone);
const date = computed({
  get: () => (typeof route.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(route.query.date) ? route.query.date : today.value),
  set: (value) => void router.replace({ query: value && value !== today.value ? { date: value } : {} }),
});
// Courts and hours are known at once; only the bookings have to be fetched.
const { data: calendar, failed, load, set } = useKeyedLoad(() => date.value, calendarApi.day);

/** The minute of the day at the club, for the line that marks the time now. */
function minuteNow(): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: props.club.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value ?? 0);
  return part('hour') * 60 + part('minute');
}
const nowMinute = ref(minuteNow());

// Bookings arrive while the page is open on the reception desk.
let timer: ReturnType<typeof setInterval>;
const refresh = () => {
  nowMinute.value = minuteNow();
  if (document.visibilityState === 'visible') void load();
};
onMounted(() => {
  timer = setInterval(refresh, REFRESH_MS);
  document.addEventListener('visibilitychange', refresh);
});
onBeforeUnmount(() => {
  clearInterval(timer);
  document.removeEventListener('visibilitychange', refresh);
});

/** Entries placed on this day: the parts before 00:00 and after 24:00 are cut off. */
const placed = computed(() =>
  (calendar.value?.entries ?? []).map((entry) => {
    const start = entry.start + daysBetween(date.value, entry.date) * DAY_MINUTES;
    return { entry, start: Math.max(start, 0), end: Math.min(start + entry.duration, DAY_MINUTES) };
  }),
);
const isClosedDay = computed(() =>
  props.club.closures.some((closure) => closure.startDate <= date.value && date.value <= closure.endDate),
);
const hours = computed(() =>
  isClosedDay.value ? [] : props.club.hours.filter((interval) => interval.weekday === weekdayOf(date.value)),
);
const isOpen = (minute: number) => hours.value.some((interval) => interval.start <= minute && minute < interval.end);

/** Whole hours around opening time and everything booked outside it. */
const bounds = computed(() => {
  const ranges = [...(hours.value.length > 0 ? hours.value : [{ start: 8 * 60, end: 22 * 60 }]), ...placed.value];
  return {
    from: Math.floor(Math.min(...ranges.map((range) => range.start)) / 60) * 60,
    to: Math.ceil(Math.max(...ranges.map((range) => range.end)) / 60) * 60,
  };
});
const rows = computed(() => {
  const { from, to } = bounds.value;
  return Array.from({ length: (to - from) / SLOT_MINUTES }, (_, index) => from + index * SLOT_MINUTES);
});
const ofCourt = (court: Court) => placed.value.filter(({ entry }) => entry.courtId === court.id);
const isFree = (court: Court, minute: number) => !ofCourt(court).some(({ start, end }) => start <= minute && minute < end);
const isToday = computed(() => date.value === today.value);
const nowTop = computed(() =>
  isToday.value && nowMinute.value >= bounds.value.from && nowMinute.value < bounds.value.to
    ? `${((nowMinute.value - bounds.value.from) / SLOT_MINUTES) * ROW_PX}px`
    : null,
);
const place = ({ start, end }: { start: number; end: number }) => ({
  top: `${((start - bounds.value.from) / SLOT_MINUTES) * ROW_PX + 1}px`,
  height: `${((end - start) / SLOT_MINUTES) * ROW_PX - 2}px`,
});

const adding = ref<{ court: Court; start: number; maxEnd: number }>();
const addOpen = ref(false);
function add(court: Court, start: number) {
  const next = Math.min(DAY_MINUTES, ...ofCourt(court).map((item) => item.start).filter((other) => other > start));
  adding.value = { court, start, maxEnd: next };
  addOpen.value = true;
}
function onSaved(updated: CalendarResponse) {
  set(updated);
  addOpen.value = false;
  toast.show(t('calendar.added'));
}

const viewing = ref<CalendarEntry>();
const viewOpen = ref(false);
const reason = ref('');
const { nameOr } = usePersonName();
const titleOf = (entry: CalendarEntry) => (entry.kind === 'block' ? t('calendar.blocked') : nameOr(entry.customerName));
function paymentText({ status, payment, price: total }: CalendarEntry) {
  if (!payment) return '';
  if (status === 'pending') return t('clubPayments.calendar.pending');
  if (payment.mode === 'club') return t('clubPayments.calendar.club', { amount: price(total ?? 0) });
  const amounts = { amount: price(payment.paid), paid: price(payment.paid), rest: price(payment.outstanding) };
  if (payment.outstanding === 0) return t('clubPayments.calendar.paid', amounts);
  return t(payment.state === 'overdue' ? 'clubPayments.calendar.overdue' : 'clubPayments.calendar.open', amounts);
}
const courtName = (entry: CalendarEntry) => props.club.courts.find((court) => court.id === entry.courtId)?.name;
const canCancel = computed(() => {
  if (!viewing.value || viewing.value.kind !== 'player') return true;
  // Decided by the payment, within minutes.
  if (viewing.value.status === 'pending') return false;
  return new Date(viewing.value.startsAt).getTime() + viewing.value.duration * 60_000 > Date.now();
});
function view(entry: CalendarEntry) {
  viewing.value = entry;
  reason.value = '';
  viewOpen.value = true;
}
async function cancel(entry: CalendarEntry) {
  await run(() => calendarApi.cancel(entry.id, reason.value.trim() || null), t('calendar.cancelled'));
  viewOpen.value = false;
  await load();
}
</script>

<template>
  <div>
    <div class="toolbar flex flex-wrap items-center gap-2">
      <v-btn :icon="mdiChevronLeft" variant="text" size="small" :aria-label="$t('calendar.previous')" @click="date = addDays(date, -1)" />
      <v-btn :icon="mdiChevronRight" variant="text" size="small" :aria-label="$t('calendar.next')" @click="date = addDays(date, 1)" />
      <h2 class="title">{{ day(date) }}</h2>
      <span v-if="isClosedDay" class="font-semibold text-[rgb(var(--v-theme-error))]">{{ $t('calendar.closedDay') }}</span>
      <span class="grow" />
      <v-btn variant="text" :disabled="date === today" @click="date = today">{{ $t('calendar.today') }}</v-btn>
      <input v-model="date" type="date" class="select" :aria-label="$t('calendar.date')" />
    </div>

    <LoadStatus :busy="!calendar && !failed" />
    <div v-if="club.courts.length === 0" class="mt-6">
      <p class="text-muted">{{ $t('calendar.noCourts') }}</p>
      <v-btn :to="{ name: 'club-courts' }" color="primary" class="mt-4">{{ $t('calendar.addCourts') }}</v-btn>
    </div>
    <LoadState v-else-if="failed && !calendar" failed class="mt-6" @retry="load" />
    <div v-else class="scroller" :aria-busy="!calendar" tabindex="0" :aria-label="day(date)" role="region">
      <div class="grid" :style="{ gridTemplateColumns: `48px repeat(${club.courts.length}, minmax(104px, 1fr))` }">
        <div class="corner" />
        <div v-for="court in club.courts" :key="court.id" class="court-name" :class="{ 'opacity-60': !court.isActive }">{{ court.name }}</div>
        <div class="times">
          <span v-for="minute in rows" :key="minute" :style="{ height: `${ROW_PX}px` }">{{ minute % 60 === 0 ? formatTime(minute) : '' }}</span>
        </div>
        <div v-for="court in club.courts" :key="court.id" class="column">
          <template v-for="minute in rows" :key="minute">
            <button
              v-if="isFree(court, minute)"
              type="button"
              class="cell"
              :disabled="!calendar"
              :class="{ closed: !isOpen(minute), hour: minute % 60 === 0 }"
              :style="{ height: `${ROW_PX}px` }"
              :aria-label="$t('calendar.addAt', { court: court.name, time: formatTime(minute) })"
              @click="add(court, minute)"
            />
            <div v-else :style="{ height: `${ROW_PX}px` }" />
          </template>
          <span v-if="nowTop" class="now" :style="{ top: nowTop }" aria-hidden="true" />
          <Skel v-if="!calendar" width="calc(100% - 4px)" height="88px" class="waiting" />
          <button
            v-for="item in ofCourt(court)"
            :key="item.entry.id"
            type="button"
            class="entry"
            :class="[item.entry.kind, { pending: item.entry.status === 'pending', overdue: item.entry.payment?.state === 'overdue' }]"
            :style="place(item)"
            @click="view(item.entry)"
          >
            <strong>{{ titleOf(item.entry) }}</strong>
            <span v-if="item.end - item.start > SLOT_MINUTES">{{ playing(item.entry.start, item.entry.duration) }}</span>
            <span v-if="item.entry.note && item.end - item.start > 60">{{ item.entry.note }}</span>
          </button>
        </div>
      </div>
    </div>

    <v-dialog v-model="addOpen" max-width="520">
      <EntryForm
        v-if="adding"
        :club="club"
        :court="adding.court"
        :date="date"
        :start="adding.start"
        :max-end="adding.maxEnd"
        @close="addOpen = false"
        @saved="onSaved"
      />
    </v-dialog>
    <section v-if="calendar && calendar.waiting.length > 0" class="waiting-card mt-4" aria-labelledby="waiting-title">
      <h3 id="waiting-title">{{ $t('calendar.waitingTitle') }}</h3>
      <p class="mb-2 text-sm text-muted">{{ $t('calendar.waitingHint') }}</p>
      <ul class="m-0 list-none p-0">
        <li v-for="item in calendar.waiting" :key="`${item.start}-${item.duration}`">
          <strong>{{ playing(item.start, item.duration) }}</strong> · {{ $t('calendar.waitingCount', item.count) }}
        </li>
      </ul>
    </section>
    <v-dialog v-model="viewOpen" max-width="460">
      <v-card v-if="viewing" :title="titleOf(viewing)" :subtitle="`${courtName(viewing)}, ${day(viewing.date)}`">
        <v-card-text>
          <p class="text-lg font-semibold">{{ playing(viewing.start, viewing.duration) }}</p>
          <p v-if="viewing.kind === 'player'">{{ $t('calendar.player') }}</p>
          <p v-if="viewing.customerContact" class="wrap-anywhere">{{ viewing.customerContact }}</p>
          <p v-if="viewing.players.length > 0" class="wrap-anywhere">{{ $t('match.players') }}: {{ viewing.players.map(nameOr).join(', ') }}</p>
          <p v-if="viewing.payment" :class="{ 'font-semibold text-[rgb(var(--v-theme-error))]': viewing.payment.state === 'overdue' }">{{ paymentText(viewing) }}</p>
          <p v-else-if="viewing.price !== null">{{ price(viewing.price) }}</p>
          <p v-if="viewing.note" class="mt-2 wrap-anywhere">{{ viewing.note }}</p>
          <v-textarea v-if="viewing.kind === 'player' && canCancel" v-model="reason" :label="$t('calendar.reason')" rows="2" maxlength="300" hide-details class="mt-5" />
        </v-card-text>
        <v-card-actions>
          <v-btn v-if="canCancel" variant="outlined" color="error" :loading="pending" @click="cancel(viewing)">
            {{ $t(viewing.kind === 'block' ? 'calendar.unblock' : 'calendar.cancel') }}
          </v-btn>
          <v-spacer />
          <v-btn variant="text" @click="viewOpen = false">{{ $t('calendar.close') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<style scoped>
.title::first-letter {
  text-transform: uppercase;
}
.title {
  display: block;
}
.waiting-card {
  padding: 20px 24px;
  border-radius: var(--radius-xl);
  background: var(--c-surface);
}
.toolbar {
  padding: 8px 12px;
  border-radius: var(--radius-pill);
  background: var(--c-surface);
}
.scroller {
  overflow: auto;
  max-height: calc(100dvh - 140px);
  margin-top: 16px;
  border-radius: var(--radius-xl);
  background: var(--c-surface);
}
.scroller:focus-visible {
  outline: 3px solid var(--c-focus);
}
.grid {
  display: grid;
  min-width: max-content;
}
.corner,
.court-name {
  position: sticky;
  top: 0;
  z-index: 3;
  padding: 14px 6px;
  border-bottom: 1px solid var(--c-line);
  background: var(--c-surface);
}
.corner {
  left: 0;
  z-index: 4;
}
.court-name {
  overflow: hidden;
  max-width: 100%;
  font-weight: 700;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.times {
  position: sticky;
  left: 0;
  z-index: 2;
  background: var(--c-surface);
  color: var(--c-text-muted);
  font-size: 0.8125rem;
  font-variant-numeric: tabular-nums;
}
.times span {
  display: block;
  padding: 2px 8px 0 0;
  text-align: right;
}
.column {
  position: relative;
  border-left: 1px solid var(--c-line);
}
.cell {
  display: block;
  width: 100%;
  border-top: 1px dotted var(--c-line);
  cursor: pointer;
}
.cell.hour {
  border-top: 1px solid var(--c-line);
}
.cell.closed {
  background: repeating-linear-gradient(135deg, var(--c-surface-variant) 0 4px, var(--c-surface) 4px 8px);
}
.cell:enabled:hover {
  background: var(--c-surface-variant);
}
.cell:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: -3px;
}
.entry {
  position: absolute;
  inset-inline: 3px;
  z-index: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 5px 10px;
  border-radius: var(--radius-sm);
  background: var(--c-brand);
  color: var(--c-on-brand);
  font-size: 0.8125rem;
  line-height: 1.35;
  text-align: left;
  cursor: pointer;
  transition: filter var(--motion-fast) var(--motion-ease);
}
.entry:hover {
  filter: brightness(1.08);
}
/* The time now: a line across the day with a dot where it starts. */
.now {
  position: absolute;
  inset-inline: 0;
  z-index: 2;
  height: 2px;
  background: var(--c-danger);
  pointer-events: none;
}
.now::before {
  content: '';
  position: absolute;
  top: -4px;
  left: -4px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--c-danger);
}
.waiting {
  position: absolute;
  top: 121px;
  left: 2px;
}
.column:nth-of-type(even) .waiting {
  top: 241px;
}
.cell:disabled {
  cursor: default;
}
.entry > * {
  overflow: hidden;
  max-width: 100%;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.entry.manual {
  background: var(--c-surface-strong);
  color: var(--c-text);
}
.entry.block {
  background: repeating-linear-gradient(135deg, var(--c-neutral-fill) 0 6px, transparent 6px 12px), var(--c-neutral-fill);
  color: var(--c-on-neutral-fill);
}
.entry.pending {
  opacity: 0.6;
}
.entry.overdue {
  box-shadow: inset 5px 0 0 var(--c-danger-line);
  padding-left: 14px;
}
.entry:focus-visible {
  outline: 3px solid var(--c-text);
  outline-offset: -1px;
  z-index: 2;
}
</style>
