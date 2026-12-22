<script setup lang="ts">
import { mdiPencilOutline, mdiPlus } from '@mdi/js';
import {
  findPriceClash,
  MAX_PRICE_LEI,
  priceGaps,
  WEEKDAYS,
  type ClubDetails,
  type OpeningInterval,
  type PriceRule,
} from '@bookpadel/shared';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { clubApi } from '@/api/clubs.ts';
import DayPicker from '@/components/DayPicker.vue';
import PriceWeek from '@/components/PriceWeek.vue';
import SaveBar from '@/components/SaveBar.vue';
import TimeSelect from '@/components/TimeSelect.vue';
import { useAction } from '@/composables/useAction.ts';
import { useFormat } from '@/composables/useFormat.ts';
import { useUnsavedGuard } from '@/composables/useUnsavedGuard.ts';
import { useClubStore } from '@/stores/club.ts';

/** A rule while it is being typed: the price can be empty. */
interface Row extends Omit<PriceRule, 'pricePerHour'> {
  key: number;
  lei: number | '';
}

const props = defineProps<{ club: ClubDetails }>();
const store = useClubStore();
const { t } = useI18n();
const { weekday, range } = useFormat();
const { pending, run } = useAction();

let nextKey = 0;
const fromRule = ({ pricePerHour, ...rule }: PriceRule, key: number): Row => ({
  ...rule,
  weekdays: [...rule.weekdays],
  key,
  lei: pricePerHour / 100,
});
const rows = ref<Row[]>(props.club.priceRules.map((rule) => fromRule(rule, nextKey++)));
const scope = ref<string | null>(null);
const visible = computed(() => rows.value.filter((row) => row.courtId === scope.value));
const scopeCourt = computed(() => props.club.courts.find((court) => court.id === scope.value));

const hasPrice = (row: Row) => Number.isInteger(row.lei) && Number(row.lei) >= 1 && Number(row.lei) <= MAX_PRICE_LEI;
const toRule = ({ courtId, weekdays, start, end, lei }: Row): PriceRule => ({
  courtId,
  weekdays: [...weekdays].sort(),
  start,
  end,
  pricePerHour: Number(lei) * 100,
});
/** What the week looks like right now; rows still being typed do not count. */
const draft = computed(() => rows.value.filter(hasPrice).map(toRule));

const plain = (list: Row[]) => JSON.stringify(list.map(toRule));
const isDirty = computed(() => plain(rows.value) !== plain(props.club.priceRules.map(fromRule)));
useUnsavedGuard(isDirty);

const checked = ref(false);
const problems = computed(() => {
  const found = new Map<number, string>();
  const clash = findPriceClash(rows.value.map(toRule));
  if (clash >= 0) found.set(rows.value[clash]!.key, 'time_overlap');
  for (const row of rows.value) {
    if (!hasPrice(row)) found.set(row.key, 'price_invalid');
    if (row.start >= row.end) found.set(row.key, 'time_order');
    if (row.weekdays.length === 0) found.set(row.key, 'weekdays_required');
  }
  return found;
});

/** For one court, or in the general view for any court that can be booked. */
const gaps = computed(() => {
  const active = props.club.courts.filter((court) => court.isActive).map((court) => court.id);
  const courts = scope.value === null && active.length > 0 ? active : [scope.value];
  const found = courts.flatMap((courtId) => priceGaps(props.club.hours, draft.value, courtId));
  return found.filter((gap, index) => found.findIndex((g) => g.weekday === gap.weekday && range(g) === range(gap)) === index);
});
/** "Mon, Tue 08:00–10:00": the same hours on several days are listed once. */
const gapTexts = computed(() => {
  const byRange = new Map<string, number[]>();
  for (const gap of gaps.value) {
    const key = range(gap);
    byRange.set(key, [...(byRange.get(key) ?? []), gap.weekday]);
  }
  return [...byRange].map(([hours, days]) => `${days.map((day) => weekday(day, 'short')).join(', ')} ${hours}`);
});

/** Starts from the first stretch without a price, on every day that has it. */
function add() {
  const taken = visible.value.map(toRule);
  const free: OpeningInterval[] = priceGaps(props.club.hours, taken, scope.value);
  const first = free[0];
  const days = first
    ? free.filter((gap) => gap.start === first.start && gap.end === first.end).map((gap) => gap.weekday)
    : [...WEEKDAYS];
  const { start, end } = first ?? { start: 8 * 60, end: 22 * 60 };
  const row: Row = { key: nextKey++, courtId: scope.value, weekdays: days, start, end, lei: '' };
  rows.value.push(row);
  editing.value.add(row.key);
}
const remove = (row: Row) => {
  editing.value.delete(row.key);
  rows.value.splice(rows.value.indexOf(row), 1);
};

/** Tiles whose form is open; a new tile starts open because it has no price yet. */
const editing = ref(new Set<number>());
const toggle = (row: Row) => (editing.value.has(row.key) ? editing.value.delete(row.key) : editing.value.add(row.key));
const isOpen = (row: Row) => editing.value.has(row.key) || (checked.value && problems.value.has(row.key));

/** Lowest price lightest, highest darkest: the same scale as the week below. */
const prices = computed(() => [...new Set(visible.value.filter(hasPrice).map((row) => Number(row.lei)))].sort((a, b) => a - b));
function shade(row: Row) {
  if (!hasPrice(row)) return {};
  const rank = prices.value.indexOf(Number(row.lei)) / Math.max(prices.value.length - 1, 1);
  const n = prices.value.length === 1 ? 1 : Math.round(rank * 3) + 1;
  return { background: `var(--c-price-${n})`, color: `var(--c-on-price-${n})` };
}

/** Ready-made starting points for a club with no price yet. */
const presets = ['one', 'dayEvening', 'weekWeekend'] as const;
function preset(kind: (typeof presets)[number]) {
  const open = props.club.hours;
  const first = open.length > 0 ? Math.min(...open.map((hours) => hours.start)) : 8 * 60;
  const last = open.length > 0 ? Math.max(...open.map((hours) => hours.end)) : 22 * 60;
  const evening = Math.min(Math.max(18 * 60, first), last);
  const make = (weekdays: number[], start: number, end: number): Row => ({ key: nextKey++, courtId: scope.value, weekdays, start, end, lei: '' });
  const all = [...WEEKDAYS];
  const made =
    kind === 'one'
      ? [make(all, first, last)]
      : kind === 'dayEvening'
        ? [make(all, first, evening), make(all, evening, last)]
        : [make([1, 2, 3, 4, 5], first, last), make([6, 7], first, last)];
  for (const row of made) {
    rows.value.push(row);
    editing.value.add(row.key);
  }
}

async function save() {
  checked.value = true;
  const broken = rows.value.find((row) => problems.value.has(row.key));
  if (broken) {
    scope.value = broken.courtId;
    return;
  }
  if (await run(() => store.apply(clubApi.savePrices(draft.value)), t('common.saved'))) checked.value = false;
}
</script>

<template>
  <div>
    <div class="top">
      <p class="max-w-prose text-muted">{{ $t('club.prices.lead') }}</p>
      <label v-if="club.courts.length > 0" class="block">
        <span class="mb-2 block font-semibold">{{ $t('club.prices.scope') }}</span>
        <select v-model="scope" class="select min-w-60">
          <option :value="null">{{ $t('club.prices.allCourts') }}</option>
          <option v-for="court in club.courts" :key="court.id" :value="court.id">{{ court.name }}</option>
        </select>
      </label>
    </div>
    <p v-if="scopeCourt" class="mt-3 max-w-prose text-muted">{{ $t('club.prices.courtHint', { name: scopeCourt.name }) }}</p>

    <div v-if="visible.length === 0" class="start">
      <p class="font-semibold">{{ $t('club.prices.empty') }}</p>
      <p class="text-muted">{{ $t('club.prices.quickStart') }}</p>
      <div class="presets">
        <v-btn v-for="kind in presets" :key="kind" variant="tonal" color="primary" rounded="pill" @click="preset(kind)">
          {{ $t(`club.prices.presets.${kind}`) }}
        </v-btn>
      </div>
    </div>

    <div class="tiles">
      <article
        v-for="(row, index) in visible"
        :key="row.key"
        class="price-tile"
        :class="{ open: isOpen(row) }"
        :style="isOpen(row) ? {} : shade(row)"
        role="group"
        :aria-label="`${$t('club.prices.title')} ${index + 1}`"
      >
        <template v-if="isOpen(row)">
          <DayPicker v-model="row.weekdays" :legend="$t('club.prices.days')" />
          <div class="flex flex-wrap items-center gap-2">
            <TimeSelect v-model="row.start" kind="start" :label="$t('common.from')" />
            <span aria-hidden="true">–</span>
            <TimeSelect v-model="row.end" kind="end" :label="$t('common.to')" />
          </div>
          <span class="flex items-center gap-2">
            <input
              v-model.number="row.lei"
              type="number"
              inputmode="numeric"
              min="1"
              :max="MAX_PRICE_LEI"
              step="1"
              class="number-input w-24"
              :aria-label="$t('club.prices.price')"
              :aria-invalid="(checked && !hasPrice(row)) || undefined"
            />
            lei/h
          </span>
          <p v-if="checked && problems.has(row.key)" class="row-error" role="alert">
            {{ $t(`fieldErrors.${problems.get(row.key)}`) }}
          </p>
          <div class="flex flex-wrap gap-2">
            <v-btn variant="tonal" color="primary" size="small" :disabled="problems.has(row.key)" @click="toggle(row)">{{ $t('club.prices.done') }}</v-btn>
            <v-btn variant="text" size="small" :aria-label="$t('club.prices.removeRule', { n: index + 1 })" @click="remove(row)">
              {{ $t('common.remove') }}
            </v-btn>
          </div>
        </template>
        <template v-else>
          <div class="flex items-center justify-between gap-2">
            <span class="label">{{ $t('club.prices.rate', { n: index + 1 }) }}</span>
            <v-btn :icon="mdiPencilOutline" variant="text" size="small" color="inherit" :aria-label="`${$t('common.edit')} ${index + 1}`" @click="toggle(row)" />
          </div>
          <p class="amount">{{ row.lei }}<small>lei/h</small></p>
          <ul class="chips" :aria-label="$t('club.prices.days')">
            <li v-for="day in WEEKDAYS" :key="day" :class="{ on: row.weekdays.includes(day) }" :aria-label="weekday(day, 'long')">
              <span aria-hidden="true">{{ weekday(day, 'short').slice(0, 1).toUpperCase() }}</span>
            </li>
          </ul>
          <p class="time">{{ range(row) }}</p>
        </template>
      </article>
      <button v-if="visible.length > 0" type="button" class="price-tile add-tile" @click="add">
        <v-icon :icon="mdiPlus" />
        <span>{{ $t('club.prices.add') }}</span>
      </button>
    </div>
    <SaveBar :dirty="isDirty" :pending="pending" @save="save" />

    <div class="preview">
      <h2 class="mb-4">{{ $t('club.prices.preview') }}</h2>
      <template v-if="club.hours.length > 0">
        <PriceWeek :hours="club.hours" :rules="draft" :court-id="scope" />
        <p v-if="gaps.length === 0" class="complete">{{ $t('club.prices.complete') }}</p>
        <div v-else class="mt-3">
          <p>{{ $t('club.prices.gaps') }}</p>
          <ul class="mt-1 pl-5">
            <li v-for="gap in gapTexts" :key="gap">{{ gap }}</li>
          </ul>
        </div>
      </template>
      <template v-else>
        <p class="text-muted">{{ $t('club.prices.noHours') }}</p>
        <v-btn :to="{ name: 'club-schedule' }" color="primary" class="mt-4">{{ $t('club.prices.goToSchedule') }}</v-btn>
      </template>
    </div>
  </div>
</template>

<style scoped>
.top {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
}
.start {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 24px;
  padding: clamp(18px, 3vw, 28px);
  border-radius: var(--radius-xl);
  background: var(--c-surface);
}
.presets {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}
.tiles {
  display: grid;
  gap: 12px;
  margin-top: 24px;
}
@media (min-width: 700px) {
  .tiles {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (min-width: 1100px) {
  .tiles {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
.price-tile {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  padding: 20px;
  border-radius: var(--radius-xl);
  background: var(--c-surface);
  color: var(--c-text);
}
.price-tile.open {
  background: var(--c-surface);
  outline: 2px solid var(--c-brand);
}
.label {
  font-size: 0.8125rem;
  font-weight: 650;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  opacity: 0.75;
}
.amount {
  font-size: 3.5rem;
  font-weight: 800;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.amount small {
  margin-left: 6px;
  font-size: 1rem;
  font-weight: 600;
  opacity: 0.75;
}
.chips {
  display: flex;
  gap: 6px;
  padding: 0;
  list-style: none;
}
.chips li {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  font-size: 0.75rem;
  font-weight: 700;
  opacity: 0.35;
}
.chips li.on {
  background: color-mix(in srgb, currentColor 22%, transparent);
  opacity: 1;
}
.time {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.add-tile {
  align-items: center;
  justify-content: center;
  min-height: 200px;
  border: 2px dashed var(--c-line-strong);
  background: transparent;
  color: var(--c-text-muted);
  font-weight: 650;
  cursor: pointer;
  transition: border-color var(--motion-base) var(--motion-ease), color var(--motion-base) var(--motion-ease);
}
.add-tile:hover,
.add-tile:focus-visible {
  border-color: var(--c-brand);
  color: var(--c-text);
}
.preview {
  margin-top: 16px;
  padding: clamp(18px, 3vw, 28px);
  border-radius: var(--radius-xl);
  background: var(--c-surface);
}
.complete {
  display: inline-block;
  margin-top: 12px;
  padding: 6px 14px;
  border-radius: var(--radius-pill);
  background: var(--c-ball);
  color: var(--c-on-ball);
  font-weight: 650;
}
</style>
