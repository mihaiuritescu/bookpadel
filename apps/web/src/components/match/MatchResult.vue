<script setup lang="ts">
import type { Match, MatchResult, ResultPlayer } from '@bookpadel/shared';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { resultApi } from '@/api/results.ts';
import ResultDialog from '@/components/match/ResultDialog.vue';
import { useAction } from '@/composables/useAction.ts';
import { useFormat } from '@/composables/useFormat.ts';
import { usePersonName } from '@/composables/usePersonName.ts';
import { useSessionStore } from '@/stores/session.ts';

const props = defineProps<{ match: Match }>();
const emit = defineEmits<{ changed: [match: Match] }>();
const { t } = useI18n();
const { ago } = useFormat();
const { pending, run } = useAction();
const { fullNameOf } = usePersonName();
const session = useSessionStore();

const isDialogOpen = ref(false);
const result = computed(() => props.match.result);
const nameOf = (place: ResultPlayer) => (place.player ? fullNameOf(place.player) : place.guestName || t('match.guest'));
const teams = computed(() => {
  const current = result.value;
  if (!current) return [];
  return [
    { key: 'a', names: current.teamA.map(nameOf).join(' · '), won: current.winner === 'a' },
    { key: 'b', names: current.teamB.map(nameOf).join(' · '), won: current.winner === 'b' },
  ];
});
const sets = (current: MatchResult, team: 'a' | 'b') =>
  current.sets.map((set) => (team === 'a' ? set.a : set.b));
const isMine = computed(() => result.value?.submittedBy === session.user?.id);
const statusText = computed(() => {
  const current = result.value;
  if (!current) return '';
  if (current.status === 'pending') {
    return t(current.canAnswer ? 'results.asked' : 'results.waiting', { when: current.confirmsAt ? ago(current.confirmsAt) : '' });
  }
  return t(`results.status.${current.status}`);
});

async function answer(accept: boolean) {
  await run(async () => emit('changed', await resultApi.answer(props.match.id, accept)), t(accept ? 'results.confirmed' : 'results.rejectedToast'));
}
</script>

<template>
  <section v-if="result || match.canEnterResult" class="result mt-8">
    <h2>{{ $t('results.title') }}</h2>
    <template v-if="result">
      <p class="mt-2 text-muted" role="status">
        {{ statusText }}
        <template v-if="result.status !== 'rejected'"> · {{ $t(result.isCompetitive ? 'results.competitiveShort' : 'results.friendly') }}</template>
      </p>
      <table v-if="result.status !== 'rejected'" class="score mt-3">
        <caption class="sr-only">{{ $t('results.title') }}</caption>
        <tbody>
          <tr v-for="team in teams" :key="team.key" :class="{ won: team.won }">
            <th scope="row">{{ team.names }}</th>
            <td v-for="(games, index) in sets(result, team.key as 'a' | 'b')" :key="index" :class="{ stb: result.sets[index]?.superTieBreak }">{{ games }}</td>
          </tr>
        </tbody>
      </table>
      <div v-if="result.canAnswer" class="mt-4 flex flex-wrap gap-2">
        <v-btn color="primary" :loading="pending" @click="answer(true)">{{ $t('results.correct') }}</v-btn>
        <v-btn variant="outlined" color="error" :disabled="pending" @click="answer(false)">{{ $t('results.wrong') }}</v-btn>
      </div>
      <p v-else-if="result.status === 'pending' && isMine" class="mt-3 text-sm text-muted">{{ $t('results.youEntered') }}</p>
    </template>
    <v-btn v-if="match.canEnterResult" color="primary" class="mt-4" @click="isDialogOpen = true">
      {{ $t(result ? 'results.enterAgain' : 'results.enter') }}
    </v-btn>
    <p v-if="match.canEnterResult && !result" class="mt-2 text-sm text-muted">{{ $t('results.enterHint') }}</p>
    <v-dialog v-model="isDialogOpen" max-width="520" scrollable>
      <ResultDialog v-if="isDialogOpen" :match="match" @close="isDialogOpen = false" @changed="emit('changed', $event)" />
    </v-dialog>
  </section>
</template>

<style scoped>
.score {
  border-collapse: collapse;
  max-width: 100%;
}
.score th {
  padding: 8px 20px 8px 0;
  font-weight: 500;
  text-align: left;
  overflow-wrap: anywhere;
}
.score td {
  min-width: 2.2em;
  padding: 8px 6px;
  font-size: 1.25rem;
  font-variant-numeric: tabular-nums;
  text-align: center;
}
.score tr + tr {
  border-top: 1px solid var(--color-line);
}
.score .won th,
.score .won td {
  font-weight: 750;
}
.score .stb {
  font-style: italic;
}
</style>
