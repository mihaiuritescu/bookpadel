<script setup lang="ts">
import type { PlayerHistory } from '@bookpadel/shared';
import LevelTrend from '@/components/LevelTrend.vue';
import BentoTile from '@/components/ui/BentoTile.vue';
import { useFormat } from '@/composables/useFormat.ts';

defineProps<{ history: PlayerHistory }>();
const { date } = useFormat();
const names = (people: { firstName: string; lastName: string }[]) => people.map((person) => `${person.firstName} ${person.lastName}`.trim()).join(', ');
const score = (match: PlayerHistory['matches'][number]) => match.sets.map((set) => `${set.mine}–${set.theirs}`).join('  ');
const sign = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(2)}`;
</script>

<template>
  <BentoTile v-if="history.matches.length > 0 || history.levels.length >= 2" as="section" class="mt-4" data-testid="player-history">
    <h2>{{ $t('player.history') }}</h2>
    <LevelTrend v-if="history.levels.length >= 2" :points="history.levels" :label="$t('player.trend')" />
    <ul v-if="history.matches.length > 0" class="matches">
      <li v-for="(match, index) in history.matches" :key="index">
        <span class="chip" :class="match.won ? 'won' : 'lost'" :title="$t(match.won ? 'stats.won' : 'stats.lost')">{{ $t(match.won ? 'stats.wonShort' : 'stats.lostShort') }}</span>
        <div class="min-w-0">
          <p class="score">
            {{ score(match) }}
            <span class="kind">{{ $t(match.isCompetitive ? 'player.competitive' : 'player.friendly') }}</span>
            <span v-if="match.level" class="delta">{{ sign(match.level.after - match.level.before) }}</span>
          </p>
          <p class="text-muted wrap-anywhere">{{ date(match.date) }} · {{ match.clubName }}</p>
          <p v-if="match.partners.length > 0 || match.opponents.length > 0" class="text-muted wrap-anywhere">
            <template v-if="match.partners.length > 0">{{ $t('player.with', { names: names(match.partners) }) }}</template>
            <template v-if="match.partners.length > 0 && match.opponents.length > 0"> · </template>
            <template v-if="match.opponents.length > 0">{{ $t('player.against', { names: names(match.opponents) }) }}</template>
          </p>
        </div>
      </li>
    </ul>
  </BentoTile>
</template>

<style scoped>
.matches {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 16px 0 0;
  padding: 0;
  list-style: none;
}
li {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  padding: 12px 0;
}
li + li {
  border-top: 1px solid var(--c-line);
}
.score {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.kind {
  margin-left: 8px;
  color: var(--c-text-muted);
  font-size: 0.8125rem;
  font-weight: 500;
}
.delta {
  margin-left: 8px;
  padding: 1px 8px;
  border-radius: var(--radius-pill);
  background: var(--c-surface-variant);
  font-size: 0.8125rem;
}
.chip {
  display: inline-grid;
  flex: none;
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
