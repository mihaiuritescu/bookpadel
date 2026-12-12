<script setup lang="ts">
import { mdiClose } from '@mdi/js';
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
  rows.value.push({ key: nextKey++, courtId: scope.value, weekdays: days, start, end, lei: '' });
}
const remove = (row: Row) => rows.value.splice(rows.value.indexOf(row), 1);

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
    <p class="max-w-prose text-muted">{{ $t('club.prices.lead') }}</p>

    <label v-if="club.courts.length > 0" class="mt-6 block">
      <span class="mb-2 block font-semibold">{{ $t('club.prices.scope') }}</span>
      <select v-model="scope" class="select min-w-60">
        <option :value="null">{{ $t('club.prices.allCourts') }}</option>
        <option v-for="court in club.courts" :key="court.id" :value="court.id">{{ court.name }}</option>
      </select>
    </label>
    <p v-if="scopeCourt" class="mt-3 max-w-prose text-muted">{{ $t('club.prices.courtHint', { name: scopeCourt.name }) }}</p>

    <div class="layout">
      <div>
        <p v-if="visible.length === 0" class="text-muted">{{ $t('club.prices.empty') }}</p>
        <div v-for="(row, index) in visible" :key="row.key" class="rule" role="group" :aria-label="`${$t('club.prices.title')} ${index + 1}`">
          <DayPicker v-model="row.weekdays" :legend="$t('club.prices.days')" />
          <div class="flex flex-wrap items-center gap-2">
            <TimeSelect v-model="row.start" kind="start" :label="$t('common.from')" />
            <span aria-hidden="true">–</span>
            <TimeSelect v-model="row.end" kind="end" :label="$t('common.to')" />
            <span class="flex items-center gap-2">
              <input
                v-model.number="row.lei"
                type="number"
                inputmode="numeric"
                min="1"
                :max="MAX_PRICE_LEI"
                step="1"
                class="number-input w-20"
                :aria-label="$t('club.prices.price')"
                :aria-invalid="(checked && !hasPrice(row)) || undefined"
              />
              lei/h
            </span>
            <v-btn :icon="mdiClose" variant="text" size="small" :aria-label="$t('club.prices.removeRule', { n: index + 1 })" @click="remove(row)" />
          </div>
          <p v-if="checked && problems.has(row.key)" class="row-error" role="alert">
            {{ $t(`fieldErrors.${problems.get(row.key)}`) }}
          </p>
        </div>
        <v-btn variant="outlined" color="primary" class="mt-5" @click="add">{{ $t('club.prices.add') }}</v-btn>
        <SaveBar :dirty="isDirty" :pending="pending" @save="save" />
      </div>

      <div>
        <h2 class="mb-4">{{ $t('club.prices.preview') }}</h2>
        <template v-if="club.hours.length > 0">
          <PriceWeek :hours="club.hours" :rules="draft" :court-id="scope" />
          <p v-if="gaps.length === 0" class="mt-3 font-medium">{{ $t('club.prices.complete') }}</p>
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
  </div>
</template>

<style scoped>
.layout {
  display: grid;
  gap: 40px 56px;
  margin-top: 28px;
}
.layout > * {
  min-width: 0;
}
@media (min-width: 960px) {
  .layout {
    grid-template-columns: 1fr 1fr;
  }
}
.rule {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-block: 16px;
  border-bottom: 1px solid var(--color-line);
}
.rule:first-child {
  padding-top: 0;
}
</style>
