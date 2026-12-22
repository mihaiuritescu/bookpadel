<script setup lang="ts">
import { RANKING_PERIODS, type RankingEntry, type RankingPeriod } from '@bookpadel/shared';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { resultApi } from '@/api/results.ts';
import LoadState from '@/components/LoadState.vue';
import SegmentedControl from '@/components/ui/SegmentedControl.vue';
import PlayerLine from '@/components/social/PlayerLine.vue';
import Skel from '@/components/Skel.vue';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';

const props = defineProps<{ clubId: string }>();
const { t } = useI18n();
const period = ref<RankingPeriod>('month');
const periods = computed(() => RANKING_PERIODS.map((value) => ({ value, label: t(`ranking.${value}`) })));
const { data: ranking, failed, load } = useKeyedLoad(
  () => `${props.clubId}:${period.value}`,
  () => resultApi.ranking(props.clubId, period.value),
);
</script>

<template>
  <section>
    <h2>{{ $t('ranking.title') }}</h2>
    <p class="mt-2 text-muted">{{ $t('ranking.hint') }}</p>
    <SegmentedControl v-model="period" :options="periods" :label="$t('ranking.period')" class="mt-3" />
    <LoadState v-if="!ranking" :failed="failed" class="mt-4" @retry="load"><Skel width="min(24em, 100%)" height="132px" /></LoadState>
    <p v-else-if="ranking.entries.length === 0" class="mt-4 text-muted">{{ $t('ranking.empty') }}</p>
    <ol v-else class="mt-2 list-none p-0" :class="{ stale: ranking.period !== period }">
      <li v-for="entry in [...ranking.entries, ...(ranking.me ? [ranking.me] : [])] as RankingEntry[]" :key="entry.player.id" class="row">
        <span class="rank">{{ entry.rank }}</span>
        <PlayerLine :player="entry.player" :note="$t('ranking.note', { points: entry.points, played: entry.played, won: entry.won })" class="min-w-0 grow" />
      </li>
    </ol>
  </section>
</template>

<style scoped>
.row {
  display: flex;
  align-items: center;
  gap: 12px;
}
.rank {
  min-width: 2em;
  font-size: 1.25rem;
  font-weight: 750;
  font-variant-numeric: tabular-nums;
  text-align: right;
}
</style>
