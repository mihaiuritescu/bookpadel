<script setup lang="ts">
import { ref } from 'vue';
import { bookingApi } from '@/api/bookings.ts';
import BookingRow from '@/components/booking/BookingRow.vue';
import LoadState from '@/components/LoadState.vue';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';
import { useLive } from '@/composables/useLive.ts';

const scopes = ['upcoming', 'pending', 'past'] as const;
const emptyText = { upcoming: 'bookings.emptyUpcoming', pending: 'bookings.emptyPending', past: 'bookings.emptyPast' } as const;
const scope = ref<(typeof scopes)[number]>('upcoming');
const { data: bookings, failed, load } = useKeyedLoad(
  () => scope.value,
  () => bookingApi.list(scope.value),
);
useLive('match', () => void load());
useLive('resync', () => void load());
</script>

<template>
  <div class="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1>{{ $t('titles.bookings') }}</h1>
      <v-btn :to="{ name: 'clubs' }" color="primary">{{ $t('bookings.find') }}</v-btn>
    </div>
    <fieldset class="mt-5 mb-6">
      <legend class="visually-hidden">{{ $t('titles.bookings') }}</legend>
      <div class="flex gap-2">
        <label v-for="option in scopes" :key="option" class="choice flex-1 items-center px-2! sm:min-w-32 sm:flex-none">
          <input v-model="scope" type="radio" name="scope" :value="option" class="visually-hidden" />
          <strong>{{ $t(`bookings.${option}`) }}</strong>
        </label>
      </div>
    </fieldset>
    <LoadState v-if="!bookings" :failed="failed" @retry="load">
      <div class="flex flex-col gap-3"><BookingRow v-for="row in 3" :key="row" :booking="null" /></div>
    </LoadState>
    <ul v-else-if="bookings.length > 0" class="m-0 flex list-none flex-col gap-3 p-0">
      <li v-for="booking in bookings" :key="booking.id"><BookingRow :booking="booking" /></li>
    </ul>
    <p v-else class="text-muted">{{ $t(emptyText[scope]) }}</p>
  </div>
</template>
