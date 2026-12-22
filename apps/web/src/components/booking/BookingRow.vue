<script setup lang="ts">
import { weekdayOf, type Match } from '@bookpadel/shared';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import PlayerStack from '@/components/match/PlayerStack.vue';
import Skel from '@/components/Skel.vue';
import { useFormat } from '@/composables/useFormat.ts';

const props = defineProps<{
  /** Null shows a placeholder of the same size. */
  booking: Match | null;
}>();
const { locale } = useI18n();
const { weekday, day, playing } = useFormat();
const month = computed(() =>
  new Intl.DateTimeFormat(locale.value, { month: 'short', timeZone: 'UTC' }).format(new Date(props.booking?.date ?? 0)).replace('.', ''),
);
</script>

<template>
  <div v-if="!booking" class="row">
    <span class="date placeholder">
      <span>&nbsp;</span>
      <strong>&nbsp;</strong>
      <span>&nbsp;</span>
    </span>
    <span class="min-w-0 grow">
      <strong class="block text-lg"><Skel width="7em" /></strong>
      <span class="block"><Skel width="min(16em, 90%)" /></span>
      <span class="mt-1 flex h-8 items-center"><Skel width="112px" height="28px" /></span>
    </span>
  </div>
  <RouterLink v-else :to="{ name: 'booking', params: { id: booking.id } }" class="row link-row" :class="{ cancelled: booking.status === 'cancelled' }">
    <span class="date" :title="day(booking.date)">
      <span>{{ weekday(weekdayOf(booking.date), 'short') }}</span>
      <strong>{{ Number(booking.date.slice(8)) }}</strong>
      <span>{{ month }}</span>
    </span>
    <span class="min-w-0 grow">
      <strong class="block text-lg">{{ playing(booking.start, booking.duration) }}</strong>
      <span class="block wrap-anywhere">{{ booking.club.name }}, {{ booking.court.name }}</span>
      <span v-if="booking.myStatus === 'invited'" class="font-semibold text-accent">{{ $t('bookings.invitedYou') }}</span>
      <span v-else-if="booking.myStatus === 'requested'" class="text-muted">{{ $t('bookings.waiting') }}</span>
      <PlayerStack v-if="booking.status !== 'cancelled'" :match="booking" class="mt-1" />
      <span v-if="booking.status === 'cancelled'" class="font-semibold text-[rgb(var(--v-theme-error))]">{{ $t('bookings.cancelled') }}</span>
    </span>
  </RouterLink>
</template>

<style scoped>
.row {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 14px;
  border-radius: var(--radius-lg);
  background: var(--c-surface);
  color: inherit;
  text-decoration: none;
}
.link-row:hover {
  box-shadow: inset 0 0 0 2px var(--c-focus);
}
.link-row:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: 2px;
}
.date {
  display: flex;
  flex: 0 0 60px;
  flex-direction: column;
  align-items: center;
  padding: 7px 0;
  border-radius: var(--radius-md);
  background: var(--c-brand);
  color: var(--c-on-brand);
  font-size: 0.8125rem;
  line-height: 1.25;
}
.date strong {
  font-size: 1.375rem;
}
.row strong.text-lg {
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.01em;
}
.placeholder {
  background: var(--c-surface-strong);
}
.cancelled .date {
  background: var(--c-neutral-fill);
  color: var(--c-on-neutral-fill);
}
</style>
