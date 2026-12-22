<script setup lang="ts">
import { mdiCheckCircle, mdiChevronRight, mdiCircleOutline } from '@mdi/js';
import { missingSetup, priceBlocks, type ClubDetails } from '@bookpadel/shared';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { clubApi } from '@/api/clubs.ts';
import { useAction } from '@/composables/useAction.ts';
import { useClubStore } from '@/stores/club.ts';

const props = defineProps<{ club: ClubDetails }>();
const store = useClubStore();
const { t } = useI18n();
const { pending, run } = useAction();

const missing = computed(() => missingSetup(props.club));
const canSubmit = computed(() => props.club.status === 'draft' || props.club.status === 'rejected');

const priceSummary = computed(() => {
  const courts = props.club.courts.filter((court) => court.isActive);
  const prices = courts
    .flatMap((court) => priceBlocks(props.club.hours, props.club.priceRules, court.id))
    .map((block) => (block.pricePerHour ?? 0) / 100);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  return min === max ? t('club.overview.priceSingle', { price: min }) : t('club.overview.priceRange', { min, max });
});

const steps = computed(() => {
  const { club } = props;
  const summary = {
    courts: () => t('club.overview.courtCount', club.courts.filter((court) => court.isActive).length),
    hours: () => t('club.overview.dayCount', new Set(club.hours.map((interval) => interval.weekday)).size),
    prices: () => priceSummary.value,
  };
  const step = (key: keyof typeof summary, route: string) => {
    const done = !missing.value.includes(key);
    return { key, route, done, text: done ? summary[key]() : t(`club.overview.missing.${key}`) };
  };
  return [
    { key: 'details', route: 'club-details', done: true, text: `${club.address}, ${club.city}` },
    step('courts', 'club-courts'),
    step('hours', 'club-schedule'),
    step('prices', 'club-prices'),
  ];
});

const message = computed(() => {
  if (props.club.status === 'draft') return null;
  if (props.club.status === 'approved' && missing.value.length > 0) return t('club.overview.approvedIncomplete');
  return t(`club.overview.${props.club.status}`);
});
</script>

<template>
  <div class="max-w-2xl">
    <p v-if="message" class="text-lg">{{ message }}</p>
    <p v-if="club.statusNote" class="note">{{ $t('club.overview.reason', { note: club.statusNote }) }}</p>
    <p v-if="club.status === 'approved'" class="mt-3">
      <RouterLink :to="{ name: 'club-page', params: { id: club.id } }" class="link">{{ $t('club.overview.publicPage') }}</RouterLink>
    </p>
    <h2 v-if="missing.length > 0" :class="{ 'mt-8': message }">{{ $t('club.overview.setupTitle') }}</h2>
    <ul class="steps">
      <li v-for="step in steps" :key="step.key">
        <RouterLink :to="{ name: step.route }">
          <v-icon :icon="step.done ? mdiCheckCircle : mdiCircleOutline" :class="step.done ? 'text-accent' : 'text-muted'" />
          <span class="min-w-0 grow">
            <strong class="block">{{ $t(`club.overview.steps.${step.key}`) }}</strong>
            <span class="text-muted">{{ step.text }}</span>
          </span>
          <v-icon :icon="mdiChevronRight" class="text-muted" />
        </RouterLink>
      </li>
    </ul>
    <template v-if="canSubmit">
      <v-btn
        color="primary"
        size="large"
        :disabled="missing.length > 0"
        :loading="pending"
        @click="run(() => store.apply(clubApi.submit()), $t('club.overview.submitted'))"
      >
        {{ $t('club.overview.submit') }}
      </v-btn>
      <p class="mt-3 text-muted">{{ $t('club.overview.submitHint') }}</p>
    </template>
  </div>
</template>

<style scoped>
.note {
  margin-top: 12px;
  padding: 14px 18px;
  border-radius: var(--radius-md);
  background: var(--c-danger-bg);
  color: var(--c-on-danger-bg);
  overflow-wrap: anywhere;
  white-space: pre-line;
}
.steps {
  display: grid;
  gap: 10px;
  margin: 16px 0 28px;
  padding: 0;
  list-style: none;
}
.steps a {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px 18px;
  border-radius: var(--radius-lg);
  background: var(--c-surface);
  color: inherit;
  text-decoration: none;
}
.steps a:hover {
  box-shadow: inset 0 0 0 2px var(--c-focus);
}
.steps a:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: 2px;
}
</style>
