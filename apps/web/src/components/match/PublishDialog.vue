<script setup lang="ts">
import { JOIN_MODES, LEVEL_MAX, LEVEL_MIN, LEVEL_STEP, matchSettingsSchema, VISIBILITIES, type Match } from '@bookpadel/shared';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { matchApi } from '@/api/social.ts';
import ChoiceCards from '@/components/ChoiceCards.vue';
import { useForm } from '@/composables/useForm.ts';
import { useToastStore } from '@/stores/toast.ts';

const props = defineProps<{ match: Match }>();
const emit = defineEmits<{ close: []; changed: [match: Match] }>();
const { t } = useI18n();
const toast = useToastStore();

const visibilities = computed(() =>
  VISIBILITIES.map((value) => ({ value, title: t(`publish.${value}`), hint: t(`publish.${value}Hint`) })),
);
const joinModes = computed(() =>
  JOIN_MODES.map((value) => ({ value, title: t(`publish.${value}`), hint: t(`publish.${value}Hint`) })),
);
const levels = Array.from({ length: (LEVEL_MAX - LEVEL_MIN) / LEVEL_STEP + 1 }, (_, i) => LEVEL_MIN + i * LEVEL_STEP);
const bounds = [
  { field: 'levelMin', label: 'levelFrom' },
  { field: 'levelMax', label: 'levelTo' },
] as const;

const { values, errors, formError, pending, onSubmit } = useForm(
  matchSettingsSchema,
  {
    // Whoever opens this for a private match wants to open it.
    visibility: 'open' as Match['visibility'],
    joinMode: props.match.joinMode,
    levelMin: props.match.levelMin,
    levelMax: props.match.levelMax,
  },
  async (input) => {
    emit('changed', await matchApi.saveSettings(props.match.id, input));
    toast.show(t('publish.saved'));
    emit('close');
  },
);
</script>

<template>
  <v-card :title="$t('publish.title')">
    <v-card-text>
      <form id="publish-form" novalidate class="flex flex-col gap-5" @submit.prevent="onSubmit">
        <v-alert v-if="formError" type="error" role="alert">{{ formError }}</v-alert>
        <ChoiceCards v-model="values.visibility" :legend="$t('nav.matches')" :options="visibilities" />
        <template v-if="values.visibility === 'open'">
          <div class="flex flex-wrap items-center gap-3">
            <label v-for="bound in bounds" :key="bound.field" class="flex items-center gap-2">
              <span class="font-semibold">{{ $t(`publish.${bound.label}`) }}</span>
              <select v-model="values[bound.field]" class="select" :aria-invalid="!!errors.levelMax || undefined">
                <option :value="null">{{ $t('publish.any') }}</option>
                <option v-for="level in levels" :key="level" :value="level">{{ $n(level, { minimumFractionDigits: 1 }) }}</option>
              </select>
            </label>
            <p v-if="errors.levelMax" class="row-error" role="alert">{{ errors.levelMax }}</p>
          </div>
          <ChoiceCards v-model="values.joinMode" :legend="$t('publish.how')" :options="joinModes" />
        </template>
      </form>
    </v-card-text>
    <v-card-actions>
      <v-spacer />
      <v-btn variant="text" @click="$emit('close')">{{ $t('common.cancel') }}</v-btn>
      <v-btn type="submit" form="publish-form" variant="flat" color="primary" :loading="pending">{{ $t('common.save') }}</v-btn>
    </v-card-actions>
  </v-card>
</template>
