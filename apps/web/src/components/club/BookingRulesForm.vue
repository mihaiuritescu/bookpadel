<script setup lang="ts">
import { BOOKING_WINDOW_DAYS, bookingRulesSchema, CANCELLATION_HOURS, DURATIONS, type ClubDetails, type Duration } from '@bookpadel/shared';
import { useI18n } from 'vue-i18n';
import { clubApi } from '@/api/clubs.ts';
import { useFormat } from '@/composables/useFormat.ts';
import { useForm } from '@/composables/useForm.ts';
import { useClubStore } from '@/stores/club.ts';
import { useToastStore } from '@/stores/toast.ts';

const props = defineProps<{ club: ClubDetails }>();
const store = useClubStore();
const toast = useToastStore();
const { t } = useI18n();
const { cancellation } = useFormat();

const { values, errors, formError, pending, onSubmit } = useForm(
  bookingRulesSchema,
  {
    durations: [...props.club.durations] as Duration[],
    cancellationHours: props.club.cancellationHours,
    bookingWindowDays: props.club.bookingWindowDays,
  },
  async (input) => {
    await store.apply(clubApi.saveBookingRules(input));
    toast.show(t('common.saved'));
  },
);
</script>

<template>
  <form novalidate @submit.prevent="onSubmit">
    <v-alert v-if="formError" type="error" role="alert" class="mb-4">{{ formError }}</v-alert>
    <fieldset>
      <legend class="mb-2 font-semibold">{{ $t('club.schedule.durations') }}</legend>
      <div class="flex gap-2">
        <label v-for="duration in DURATIONS" :key="duration" class="choice min-w-20 items-center">
          <input v-model="values.durations" type="checkbox" :value="duration" class="visually-hidden" />
          <strong>{{ $t(`duration.${duration}`) }}</strong>
        </label>
      </div>
      <p v-if="errors.durations" class="row-error mt-2" role="alert">{{ errors.durations }}</p>
    </fieldset>
    <label class="mt-6 block">
      <span class="mb-2 block font-semibold">{{ $t('club.schedule.cancellation') }}</span>
      <select v-model="values.cancellationHours" class="select">
        <option v-for="hours in CANCELLATION_HOURS" :key="hours" :value="hours">{{ cancellation(hours) }}</option>
      </select>
    </label>
    <p class="mt-2 text-sm text-muted">{{ $t('club.schedule.cancellationHint') }}</p>
    <label class="mt-6 block">
      <span class="mb-2 block font-semibold">{{ $t('club.schedule.window') }}</span>
      <select v-model="values.bookingWindowDays" class="select">
        <option v-for="days in BOOKING_WINDOW_DAYS" :key="days" :value="days">{{ $t('club.schedule.windowOption', days) }}</option>
      </select>
    </label>
    <v-btn type="submit" color="primary" class="mt-5" :loading="pending">{{ $t('common.save') }}</v-btn>
  </form>
</template>
