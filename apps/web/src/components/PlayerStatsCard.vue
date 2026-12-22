<script setup lang="ts">
import { resultApi } from '@/api/results.ts';
import LoadState from '@/components/LoadState.vue';
import PlayerLine from '@/components/social/PlayerLine.vue';
import Skel from '@/components/Skel.vue';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';
import { useLive } from '@/composables/useLive.ts';

const { data: stats, failed, load } = useKeyedLoad(() => 'me', resultApi.stats);
useLive('match', () => void load());
</script>

<template>
  <LoadState v-if="!stats" :failed="failed" @retry="load"><Skel width="14em" height="64px" /></LoadState>
  <p v-else-if="stats.played === 0" class="text-muted">{{ $t('stats.empty') }}</p>
  <div v-else>
    <dl class="numbers">
      <div><dt>{{ $t('stats.played') }}</dt><dd>{{ stats.played }}</dd></div>
      <div><dt>{{ $t('stats.won') }}</dt><dd>{{ stats.won }}</dd></div>
      <div><dt>{{ $t('stats.lost') }}</dt><dd>{{ stats.lost }}</dd></div>
      <div><dt>{{ $t('stats.winRate') }}</dt><dd>{{ stats.winRate }}%</dd></div>
    </dl>
    <p class="mt-4">
      {{ $t('stats.sets', { won: stats.setsWon, lost: stats.setsLost }) }}
      <span class="text-muted"> · {{ $t('stats.competitive', { won: stats.competitiveWon, played: stats.competitivePlayed }) }}</span>
    </p>
    <p class="mt-2 flex flex-wrap items-center gap-2">
      <span class="text-muted">{{ $t('stats.form') }}</span>
      <span v-for="(result, index) in stats.form" :key="index" class="chip" :class="result">{{ $t(`stats.${result}Short`) }}</span>
      <span v-if="Math.abs(stats.streak) >= 2" class="text-muted">{{ $t(stats.streak > 0 ? 'stats.winStreak' : 'stats.lossStreak', { n: Math.abs(stats.streak) }) }}</span>
    </p>
    <p v-if="stats.levels.length >= 2" class="mt-2 text-muted" data-testid="level-history">
      {{ $t('stats.levelHistory', { levels: stats.levels.map((level) => level.toFixed(2)).join(' → ') }) }}
    </p>
    <template v-for="group in [{ key: 'partners', list: stats.partners }, { key: 'rivals', list: stats.rivals }]" :key="group.key">
      <template v-if="group.list.length > 0">
        <h3 class="mt-6 font-semibold">{{ $t(`stats.${group.key}`) }}</h3>
        <PlayerLine
          v-for="entry in group.list"
          :key="entry.player.id"
          :player="entry.player"
          :note="$t(`stats.${group.key}Note`, { played: entry.played, won: entry.won })"
        />
      </template>
    </template>
  </div>
</template>

<style scoped>
.numbers {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
  margin: 0;
}
@media (min-width: 560px) {
  .numbers {
    grid-template-columns: repeat(4, 1fr);
  }
}
.numbers > div {
  padding: 14px 16px;
  border-radius: var(--radius-md);
  background: var(--c-surface-variant);
}
.numbers > div:first-child {
  background: var(--c-brand);
  color: var(--c-on-brand);
}
.numbers > div:first-child dt {
  color: inherit;
  opacity: 0.85;
}
.numbers dt {
  color: var(--c-text-muted);
  font-size: 0.875rem;
}
.numbers dd {
  margin: 0;
  font-size: 1.75rem;
  font-weight: 750;
  font-variant-numeric: tabular-nums;
}
.chip {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  font-size: 0.8125rem;
  font-weight: 700;
}
.chip.won {
  background: var(--c-brand);
  color: var(--c-on-brand);
}
.chip.lost {
  background: var(--c-danger-bg);
  color: var(--c-on-danger-bg);
}
</style>
