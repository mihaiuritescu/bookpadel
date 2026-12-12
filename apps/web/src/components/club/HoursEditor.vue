<script setup lang="ts">
import { mdiClose, mdiPlus } from '@mdi/js';
import { findHoursClash, WEEKDAYS, type OpeningInterval } from '@bookpadel/shared';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { clubApi } from '@/api/clubs.ts';
import SaveBar from '@/components/SaveBar.vue';
import TimeSelect from '@/components/TimeSelect.vue';
import { useAction } from '@/composables/useAction.ts';
import { useFormat } from '@/composables/useFormat.ts';
import { useClubStore } from '@/stores/club.ts';

const props = defineProps<{ hours: OpeningInterval[] }>();
const dirty = defineModel<boolean>('dirty', { required: true });
const store = useClubStore();
const { t } = useI18n();
const { weekday, range } = useFormat();
const { pending, run } = useAction();

const DEFAULT = { start: 8 * 60, end: 22 * 60 };
const rows = ref(props.hours.map((interval) => ({ ...interval })));

const plain = (hours: OpeningInterval[]) =>
  JSON.stringify(hours.map((i) => [i.weekday, i.start, i.end]).sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!));
const isDirty = computed(() => plain(rows.value) !== plain(props.hours));
const days = computed(() =>
  WEEKDAYS.map((day) => ({ day, intervals: rows.value.filter((interval) => interval.weekday === day) })),
);
const firstOpenDay = computed(() => days.value.find(({ intervals }) => intervals.length > 0)?.day);

/** The problem in each row, shown only once saving was tried. */
const checked = ref(false);
const problems = computed(() => {
  const found = new Map<OpeningInterval, string>();
  for (const row of rows.value) if (row.start >= row.end) found.set(row, 'time_order');
  for (const { intervals } of days.value) {
    const index = findHoursClash(intervals);
    if (index >= 0) found.set(intervals[index]!, 'time_overlap');
  }
  return found;
});

function add(day: number) {
  // Continues after the last interval, so a break is the natural result.
  const last = Math.max(-1, ...rows.value.filter((row) => row.weekday === day).map((row) => row.end));
  const start = Math.min(last + 60, 23 * 60);
  rows.value.push({ weekday: day, ...(last < 0 ? DEFAULT : { start, end: Math.min(start + 240, 24 * 60) }) });
}
const remove = (interval: OpeningInterval) => rows.value.splice(rows.value.indexOf(interval), 1);

function copyToAll(day: number) {
  const source = rows.value.filter((row) => row.weekday === day);
  rows.value = WEEKDAYS.flatMap((target) => source.map((row) => ({ ...row, weekday: target })));
}

async function save() {
  checked.value = true;
  if (problems.value.size > 0) return;
  if (await run(() => store.apply(clubApi.saveHours(rows.value)), t('common.saved'))) checked.value = false;
}

// The page asks before leaving with unsaved hours.
watch(isDirty, (value) => (dirty.value = value), { immediate: true });
</script>

<template>
  <div v-for="{ day, intervals } in days" :key="day" class="day" role="group" :aria-label="weekday(day, 'long')">
    <strong class="name">{{ weekday(day, 'long') }}</strong>
    <div class="flex min-w-0 grow flex-col gap-2">
      <div v-if="intervals.length === 0" class="flex min-h-11 items-center gap-3 text-muted">
        {{ $t('club.schedule.closed') }}
        <v-btn variant="text" color="primary" :aria-label="$t('club.schedule.openDay', { day: weekday(day, 'long') })" @click="add(day)">
          {{ $t('club.schedule.open') }}
        </v-btn>
      </div>
      <div v-for="(interval, index) in intervals" :key="index" class="flex flex-wrap items-center gap-2">
        <TimeSelect v-model="interval.start" kind="start" :label="$t('common.from')" :invalid="checked && problems.has(interval)" />
        <span aria-hidden="true">–</span>
        <TimeSelect v-model="interval.end" kind="end" :label="$t('common.to')" :invalid="checked && problems.has(interval)" />
        <v-btn
          :icon="mdiClose"
          variant="text"
          size="small"
          :aria-label="$t('club.schedule.removeInterval', { range: range(interval), day: weekday(day, 'long') })"
          @click="remove(interval)"
        />
        <v-btn
          v-if="index === intervals.length - 1 && interval.end < 24 * 60"
          :icon="mdiPlus"
          variant="text"
          size="small"
          color="primary"
          :title="$t('club.schedule.addInterval')"
          :aria-label="$t('club.schedule.addIntervalDay', { day: weekday(day, 'long') })"
          @click="add(day)"
        />
        <p v-if="checked && problems.has(interval)" class="row-error" role="alert">
          {{ $t(`fieldErrors.${problems.get(interval)}`) }}
        </p>
      </div>
    </div>
  </div>
  <v-btn v-if="firstOpenDay" variant="outlined" color="primary" class="mt-4" @click="copyToAll(firstOpenDay)">
    {{ $t('club.schedule.copy', { day: weekday(firstOpenDay, 'long') }) }}
  </v-btn>
  <SaveBar :dirty="isDirty" :pending="pending" @save="save" />
</template>

<style scoped>
.day {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  padding-block: 8px;
  border-bottom: 1px solid var(--color-line);
}
.name {
  display: block;
  width: 96px;
  line-height: 44px;
}
.name::first-letter {
  text-transform: uppercase;
}
</style>
