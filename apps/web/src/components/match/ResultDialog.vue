<script setup lang="ts">
import { checkScore, type Match, type MatchPlayer, type ResultFormat, type SetScore } from '@bookpadel/shared';
import { computed, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { resultApi } from '@/api/results.ts';
import { useAction } from '@/composables/useAction.ts';
import { usePersonName } from '@/composables/usePersonName.ts';
import { useSessionStore } from '@/stores/session.ts';

const props = defineProps<{ match: Match; mode?: 'enter' | 'change' }>();
const emit = defineEmits<{ close: []; changed: [match: Match] }>();
const { t } = useI18n();
const session = useSessionStore();
const { pending, run } = useAction();
const { fullNameOf } = usePersonName();

const places = computed(() => props.match.players.filter((entry) => entry.status === 'joined'));
const me = computed(() => places.value.find((entry) => entry.player?.id === session.user?.id));
const others = computed(() => places.value.filter((entry) => entry !== me.value));
const isSingles = computed(() => props.match.capacity === 2);
const hasGuest = computed(() => places.value.some((entry) => !entry.player));
const nameOf = (entry: MatchPlayer) => (entry.player ? fullNameOf(entry.player) : entry.guestName || t('match.guest'));

// My team is "a": it is written first, and the score is read from my side.
type Row = { a: number | null; b: number | null; superTieBreak: boolean };
const isChange = props.mode === 'change';
/** A correction starts from what counts now, read from my side. */
const current = (() => {
  const result = props.match.result;
  if (!isChange || !result) return null;
  const isMineA = result.teamA.some((place) => place.player?.id === session.user?.id);
  const myTeam = isMineA ? result.teamA : result.teamB;
  return {
    partner: myTeam.find((place) => place.player?.id !== session.user?.id)?.id ?? null,
    format: result.format,
    sets: result.sets.map((set): Row => ({ a: isMineA ? set.a : set.b, b: isMineA ? set.b : set.a, superTieBreak: !!set.superTieBreak })),
    isCompetitive: result.isCompetitive,
  };
})();
const partnerId = ref<string | null>(
  current?.partner ?? (isSingles.value ? null : others.value.length === 1 ? others.value[0]!.id : null),
);
const format = ref<ResultFormat>(current?.format ?? 'best_of_3');
const rows = reactive<Row[]>(
  [0, 1, 2].map((index) => current?.sets[index] ?? { a: null, b: null, superTieBreak: false }),
);
const isCompetitive = ref(current?.isCompetitive ?? !hasGuest.value);
const visibleRows = computed(() => (format.value === 'one_set' ? rows.slice(0, 1) : rows));

/** What was filled in: a row that is half empty counts as a mistake, an empty one as not played. */
const entered = computed(() => {
  const sets: SetScore[] = [];
  let isComplete = true;
  for (const row of visibleRows.value) {
    if (row.a === null && row.b === null) continue;
    if (row.a === null || row.b === null) {
      isComplete = false;
      continue;
    }
    sets.push({ a: row.a, b: row.b, ...(row.superTieBreak && { superTieBreak: true }) });
  }
  return { sets, isComplete };
});
const check = computed(() => checkScore({ format: format.value, sets: entered.value.sets }));
const problem = computed(() => {
  if (entered.value.sets.length === 0 && entered.value.isComplete) return '';
  if (!entered.value.isComplete) return t('results.problems.incomplete');
  const first = check.value.problems[0];
  return first ? t(`results.problems.${first.code}`, { set: first.set }) : '';
});

const teams = computed(() => {
  const mine = me.value;
  if (!mine) return null;
  if (isSingles.value) return { teamA: [mine.id], teamB: others.value.map((entry) => entry.id) };
  if (!partnerId.value) return null;
  return {
    teamA: [mine.id, partnerId.value],
    teamB: others.value.filter((entry) => entry.id !== partnerId.value).map((entry) => entry.id),
  };
});
const canSave = computed(() => !!teams.value && entered.value.isComplete && check.value.isValid);

async function save() {
  if (!teams.value) return;
  const done = await run(
    async () =>
      emit(
        'changed',
        await (isChange ? resultApi.change : resultApi.enter)(props.match.id, {
          format: format.value,
          sets: entered.value.sets,
          isCompetitive: isCompetitive.value,
          ...teams.value!,
        }),
      ),
    t(isChange ? 'results.change.sent' : 'results.sent'),
  );
  if (done) emit('close');
}
</script>

<template>
  <v-card :title="$t(isChange ? 'results.change.title' : 'results.enter')">
    <v-card-text>
      <form id="result-form" novalidate class="flex flex-col gap-5" @submit.prevent="save">
        <fieldset v-if="!isSingles" class="m-0 border-0 p-0">
          <legend class="font-semibold">{{ $t('results.partner') }}</legend>
          <v-radio-group v-model="partnerId" hide-details>
            <v-radio v-for="entry in others" :key="entry.id" :value="entry.id" :label="nameOf(entry)" color="primary" />
          </v-radio-group>
        </fieldset>

        <fieldset class="m-0 border-0 p-0">
          <legend class="font-semibold">{{ $t('results.score') }}</legend>
          <v-radio-group v-model="format" inline hide-details class="mt-1">
            <v-radio value="best_of_3" :label="$t('results.bestOf3')" color="primary" />
            <v-radio value="one_set" :label="$t('results.oneSet')" color="primary" />
          </v-radio-group>
          <p class="mt-2 text-sm text-muted">{{ $t('results.scoreHint') }}</p>
          <div class="sets mt-3">
            <span />
            <span class="font-semibold">{{ $t('results.us') }}</span>
            <span class="font-semibold">{{ $t('results.them') }}</span>
            <template v-for="(row, index) in visibleRows" :key="index">
              <span class="label">
                {{ row.superTieBreak ? $t('results.superTieBreak') : $t('results.set', { n: index + 1 }) }}
              </span>
              <input v-model.number="row.a" type="number" inputmode="numeric" min="0" max="20" class="num" :aria-label="`${$t('results.set', { n: index + 1 })} ${$t('results.us')}`" />
              <input v-model.number="row.b" type="number" inputmode="numeric" min="0" max="20" class="num" :aria-label="`${$t('results.set', { n: index + 1 })} ${$t('results.them')}`" />
            </template>
          </div>
          <v-checkbox
            v-if="format === 'best_of_3'"
            v-model="rows[2]!.superTieBreak"
            :label="$t('results.superTieBreakCheck')"
            density="compact"
            hide-details
            color="primary"
          />
          <p v-if="problem" class="row-error mt-2" role="alert">{{ problem }}</p>
          <p v-else-if="check.isValid" class="mt-2 font-semibold" role="status">
            {{ $t(check.winner === 'a' ? 'results.weWon' : 'results.weLost', { us: check.setsA, them: check.setsB }) }}
          </p>
        </fieldset>

        <div>
          <v-switch v-model="isCompetitive" :disabled="hasGuest" :label="$t('results.competitive')" color="primary" hide-details />
          <p class="text-sm text-muted">{{ $t(hasGuest ? 'results.competitiveGuest' : 'results.competitiveHint') }}</p>
        </div>
        <p class="text-sm text-muted">{{ $t(isChange ? 'results.change.hint' : 'results.confirmHint') }}</p>
      </form>
    </v-card-text>
    <v-card-actions>
      <v-spacer />
      <v-btn variant="text" @click="$emit('close')">{{ $t('common.cancel') }}</v-btn>
      <v-btn type="submit" form="result-form" variant="flat" color="primary" :loading="pending" :disabled="!canSave">{{ $t(isChange ? 'results.change.save' : 'results.save') }}</v-btn>
    </v-card-actions>
  </v-card>
</template>

<style scoped>
.sets {
  display: grid;
  grid-template-columns: max-content 1fr 1fr;
  gap: 8px 12px;
  align-items: center;
  max-width: 340px;
}
.num {
  width: 100%;
  min-height: 44px;
  padding: 0 12px;
  border: 1px solid var(--c-line);
  border-radius: var(--radius-xs);
  background: var(--c-surface);
  font-size: 1.125rem;
  text-align: center;
}
.num:focus-visible {
  outline: 2px solid var(--c-focus);
  outline-offset: 1px;
}
</style>
