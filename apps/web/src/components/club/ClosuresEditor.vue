<script setup lang="ts">
import { mdiClose } from '@mdi/js';
import { closureSchema, type Closure } from '@bookpadel/shared';
import { watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { clubApi } from '@/api/clubs.ts';
import { useAction } from '@/composables/useAction.ts';
import { useFormat } from '@/composables/useFormat.ts';
import { useForm } from '@/composables/useForm.ts';
import { useClubStore } from '@/stores/club.ts';
import { useToastStore } from '@/stores/toast.ts';

defineProps<{ closures: Closure[] }>();
const store = useClubStore();
const toast = useToastStore();
const { t } = useI18n();
const { period } = useFormat();
const { pending: removing, run } = useAction();

const { values, errors, formError, pending, onSubmit, reset } = useForm(
  closureSchema,
  { startDate: '', endDate: '', reason: '' },
  async (input) => {
    await store.apply(clubApi.addClosure(input));
    reset();
    toast.show(t('club.schedule.closureAdded'));
  },
);

// Most closures are a single day.
watch(
  () => values.startDate,
  (start, previous) => {
    if (!values.endDate || values.endDate === previous) values.endDate = start;
  },
);
</script>

<template>
  <ul v-if="closures.length > 0" class="m-0 mb-6 list-none p-0">
    <li v-for="closure in closures" :key="closure.id" class="flex items-center gap-3 border-0 border-b border-solid border-line py-1">
      <div class="grow">
        <strong>{{ period(closure.startDate, closure.endDate) }}</strong>
        <span v-if="closure.reason" class="block text-muted">{{ closure.reason }}</span>
      </div>
      <v-btn
        :icon="mdiClose"
        variant="text"
        size="small"
        :disabled="removing"
        :aria-label="$t('club.schedule.removeClosure', { period: period(closure.startDate, closure.endDate) })"
        @click="run(() => store.apply(clubApi.removeClosure(closure.id)), $t('club.schedule.closureRemoved'))"
      />
    </li>
  </ul>
  <p v-else class="mb-6 text-muted">{{ $t('club.schedule.closuresEmpty') }}</p>
  <form novalidate class="max-w-xl" @submit.prevent="onSubmit">
    <v-alert v-if="formError" type="error" role="alert" class="mb-4">{{ formError }}</v-alert>
    <div class="grid gap-3 sm:grid-cols-2">
      <v-text-field v-model="values.startDate" type="date" :label="$t('club.schedule.firstDay')" :error-messages="errors.startDate" />
      <v-text-field v-model="values.endDate" type="date" :min="values.startDate" :label="$t('club.schedule.lastDay')" :error-messages="errors.endDate" />
    </div>
    <v-text-field v-model="values.reason" :label="$t('club.schedule.reason')" :error-messages="errors.reason" class="mt-3" />
    <v-btn type="submit" color="primary" class="mt-2" :loading="pending">{{ $t('club.schedule.addClosure') }}</v-btn>
  </form>
</template>
