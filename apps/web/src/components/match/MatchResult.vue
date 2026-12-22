<script setup lang="ts">
import type { Match, MatchResult, MatchResultChange, ResultPlayer } from '@bookpadel/shared';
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
const { ago, date } = useFormat();
const { pending, run } = useAction();
const { fullNameOf } = usePersonName();
const session = useSessionStore();

const dialog = ref<'enter' | 'change' | null>(null);
const isDialogOpen = computed({
  get: () => dialog.value !== null,
  set: (open) => {
    if (!open) dialog.value = null;
  },
});
const result = computed(() => props.match.result);
const nameOf = (place: ResultPlayer) => (place.player ? fullNameOf(place.player) : place.guestName || t('match.guest'));
type Score = Pick<MatchResult, 'teamA' | 'teamB' | 'winner' | 'sets'>;
const teamsOf = (score: Score) => [
  { key: 'a' as const, names: score.teamA.map(nameOf).join(' · '), won: score.winner === 'a' },
  { key: 'b' as const, names: score.teamB.map(nameOf).join(' · '), won: score.winner === 'b' },
];
const sets = (score: Pick<Score, 'sets'>, team: 'a' | 'b') => score.sets.map((set) => (team === 'a' ? set.a : set.b));
/** Who proposed a correction, by name. */
const proposerName = (change: MatchResultChange) => {
  const place = [...change.teamA, ...change.teamB].find((entry) => entry.player?.id === change.submittedBy);
  return place?.player ? fullNameOf(place.player) : t('player.deleted');
};
const isMine = computed(() => result.value?.submittedBy === session.user?.id);
const statusText = computed(() => {
  const current = result.value;
  if (!current) return '';
  if (current.status === 'pending') {
    return t(current.canAnswer ? 'results.asked' : 'results.waiting', { when: current.confirmsAt ? ago(current.confirmsAt) : '' });
  }
  return t(`results.status.${current.status}`);
});

async function answerChange(accept: boolean) {
  await run(
    async () => emit('changed', await resultApi.answerChange(props.match.id, accept)),
    t(accept ? 'results.change.accepted' : 'results.change.turnedDown'),
  );
}
async function withdraw() {
  await run(async () => emit('changed', await resultApi.withdrawChange(props.match.id)), t('results.change.withdrawn'));
}

async function answer(accept: boolean) {
  await run(async () => emit('changed', await resultApi.answer(props.match.id, accept)), t(accept ? 'results.confirmed' : 'results.rejectedToast'));
}
</script>

<template>
  <section v-if="result || match.canEnterResult" class="result">
    <h2>{{ $t('results.title') }}</h2>
    <template v-if="result">
      <p class="mt-2 text-muted" role="status">
        {{ statusText }}
        <template v-if="result.status !== 'rejected'"> · {{ $t(result.isCompetitive ? 'results.competitiveShort' : 'results.friendly') }}</template>
      </p>
      <table v-if="result.status !== 'rejected'" class="score mt-3">
        <caption class="sr-only">{{ $t('results.title') }}</caption>
        <tbody>
          <tr v-for="team in teamsOf(result)" :key="team.key" :class="{ won: team.won }">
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
      <p v-if="result.myLevel" class="mt-3" data-testid="my-level">
        {{ $t('results.myLevel', { before: result.myLevel.before.toFixed(2), after: result.myLevel.after.toFixed(2) }) }}
      </p>

      <template v-if="result.status === 'confirmed'">
        <p v-if="result.changedAt" class="mt-2 text-sm text-muted">{{ $t('results.change.changed', { when: ago(result.changedAt) }) }}</p>
        <div v-if="result.change" class="change mt-5">
          <h3 class="font-semibold">{{ $t('results.change.proposed', { name: proposerName(result.change) }) }}</h3>
          <table class="score mt-2">
            <caption class="sr-only">{{ $t('results.change.proposedCaption') }}</caption>
            <tbody>
              <tr v-for="team in teamsOf(result.change)" :key="team.key" :class="{ won: team.won }">
                <th scope="row">{{ team.names }}</th>
                <td v-for="(games, index) in sets(result.change, team.key)" :key="index" :class="{ stb: result.change.sets[index]?.superTieBreak }">{{ games }}</td>
              </tr>
            </tbody>
          </table>
          <p class="mt-1 text-sm text-muted">
            {{ $t(result.change.isCompetitive ? 'results.competitiveShort' : 'results.friendly') }} · {{ $t('results.change.until', { when: date(result.change.expiresAt) }) }}
          </p>
          <div v-if="result.change.canAnswer" class="mt-3 flex flex-wrap gap-2">
            <v-btn color="primary" :loading="pending" @click="answerChange(true)">{{ $t('results.change.accept') }}</v-btn>
            <v-btn variant="outlined" color="error" :disabled="pending" @click="answerChange(false)">{{ $t('results.change.refuse') }}</v-btn>
          </div>
          <v-btn v-else-if="result.change.canWithdraw" variant="outlined" color="primary" class="mt-3" :loading="pending" @click="withdraw">
            {{ $t('results.change.withdraw') }}
          </v-btn>
          <p v-else class="mt-2 text-sm text-muted">{{ $t('results.change.waiting') }}</p>
        </div>
        <v-btn v-if="match.canChangeResult" variant="outlined" color="primary" class="mt-4" @click="dialog = 'change'">
          {{ $t('results.change.button') }}
        </v-btn>
        <p v-if="match.canChangeResult" class="mt-2 text-sm text-muted">{{ $t('results.change.buttonHint') }}</p>
      </template>
    </template>
    <v-btn v-if="match.canEnterResult" color="primary" class="mt-4" @click="dialog = 'enter'">
      {{ $t(result ? 'results.enterAgain' : 'results.enter') }}
    </v-btn>
    <p v-if="match.canEnterResult && !result" class="mt-2 text-sm text-muted">{{ $t('results.enterHint') }}</p>
    <v-dialog v-model="isDialogOpen" max-width="520" scrollable>
      <ResultDialog v-if="dialog" :key="dialog" :match="match" :mode="dialog" @close="dialog = null" @changed="emit('changed', $event)" />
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
  border-top: 1px solid var(--c-line);
}
.score .won th,
.score .won td {
  font-weight: 750;
}
.score .stb {
  font-style: italic;
}

.result {
  margin-top: 16px;
  padding: 24px;
  border-radius: var(--radius-lg);
  background: var(--c-surface);
}
.change {
  padding: 16px;
  border-radius: var(--radius-md);
  background: var(--c-surface-raised);
}
</style>
