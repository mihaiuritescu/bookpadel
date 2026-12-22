<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { bookingApi } from '@/api/bookings.ts';
import BookingRow from '@/components/booking/BookingRow.vue';
import WaitlistList from '@/components/booking/WaitlistList.vue';
import LoadState from '@/components/LoadState.vue';
import SegmentedControl from '@/components/ui/SegmentedControl.vue';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';
import { useLive } from '@/composables/useLive.ts';

const scopes = ['upcoming', 'pending', 'past', 'waiting'] as const;
const emptyText = { upcoming: 'bookings.emptyUpcoming', pending: 'bookings.emptyPending', past: 'bookings.emptyPast' } as const;
const { t } = useI18n();
const scope = ref<(typeof scopes)[number]>('upcoming');
const options = computed(() => scopes.map((value) => ({ value, label: t(value === 'waiting' ? 'waitlist.tab' : `bookings.${value}`) })));
// The waiting list has its own page of entries: switching to it does not load the bookings again.
const listed = computed(() => (scope.value === 'waiting' ? 'upcoming' : scope.value));
const { data: bookings, failed, load } = useKeyedLoad(
  () => listed.value,
  () => bookingApi.list(listed.value),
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
    <div class="scopes mt-5 mb-6"><SegmentedControl v-model="scope" :options="options" :label="$t('titles.bookings')" /></div>
    <WaitlistList v-if="scope === 'waiting'" />
    <LoadState v-else-if="!bookings" :failed="failed" @retry="load">
      <div class="flex flex-col gap-3"><BookingRow v-for="row in 3" :key="row" :booking="null" /></div>
    </LoadState>
    <ul v-else-if="bookings.length > 0" class="m-0 flex list-none flex-col gap-3 p-0">
      <li v-for="booking in bookings" :key="booking.id"><BookingRow :booking="booking" /></li>
    </ul>
    <p v-else class="text-muted">{{ $t(emptyText[scope as keyof typeof emptyText]) }}</p>
  </div>
</template>

<style scoped>
/* Four options across, whatever the width: they share it instead of pushing the page sideways. */
.scopes :deep(.segmented) {
  display: flex;
  width: 100%;
}
.scopes :deep(button) {
  flex: 1;
  padding-inline: 6px;
  font-size: 0.9375rem;
  white-space: nowrap;
}
@media (min-width: 640px) {
  .scopes :deep(.segmented) {
    display: inline-flex;
    width: auto;
  }
  .scopes :deep(button) {
    flex: none;
    padding-inline: 18px;
  }
}
</style>
