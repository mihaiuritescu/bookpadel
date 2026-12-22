<script setup lang="ts">
import { computed } from 'vue';
import { bookingApi } from '@/api/bookings.ts';
import BookingRow from '@/components/booking/BookingRow.vue';
import UserAvatar from '@/components/UserAvatar.vue';
import LoadState from '@/components/LoadState.vue';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';
import { useLiveStore } from '@/stores/live.ts';
import { useSessionStore } from '@/stores/session.ts';

const session = useSessionStore();
const live = useLiveStore();
const { data: upcoming, failed, load } = useKeyedLoad(
  () => 'upcoming',
  () => bookingApi.list('upcoming'),
);
const { data: pendingMatches } = useKeyedLoad(
  () => 'pending',
  () => bookingApi.list('pending'),
);
const invitations = computed(() => pendingMatches.value?.filter((match) => match.myStatus === 'invited') ?? []);
const player = computed(() => session.user?.player);
const isIncomplete = computed(() => player.value && (player.value.level === null || !player.value.preferredSide));
</script>

<template>
  <div v-if="session.user" class="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6 sm:py-14">
    <h1>{{ $t('home.greeting', { name: session.user.firstName }) }}</h1>

    <section v-if="live.counts.overdueBookingId" class="overdue">
      <p class="grow font-semibold">{{ $t('pay.overdue') }}</p>
      <v-btn :to="{ name: 'booking', params: { id: live.counts.overdueBookingId } }" color="error">{{ $t('pay.goToOverdue') }}</v-btn>
    </section>

    <section class="mt-8">
      <h2>{{ $t('home.next') }}</h2>
      <!-- As tall as one booking whatever it shows, so nothing below moves. -->
      <div class="mt-3 mb-4 flex min-h-32 flex-col justify-center">
        <LoadState v-if="!upcoming" :failed="failed" @retry="load"><BookingRow :booking="null" /></LoadState>
        <BookingRow v-else-if="upcoming[0]" :booking="upcoming[0]" />
        <p v-else class="text-muted">{{ $t('home.noNext') }}</p>
      </div>
      <div class="actions">
        <v-btn :to="{ name: 'clubs' }" color="secondary" size="large">{{ $t('bookings.find') }}</v-btn>
        <v-btn :to="{ name: 'clubs', query: { favourites: '1' } }" variant="outlined" color="primary" size="large">{{ $t('favourites.title') }}</v-btn>
        <v-btn :to="{ name: 'matches' }" variant="outlined" color="primary" size="large">{{ $t('titles.matches') }}</v-btn>
        <!-- Last, so that arriving late it moves nothing above it. -->
        <v-btn v-if="upcoming && upcoming.length > 1" :to="{ name: 'bookings' }" variant="text" size="large">{{ $t('bookings.back') }}</v-btn>
      </div>
    </section>

    <section v-if="isIncomplete" class="mt-8 rounded-lg bg-surface p-6">
      <h2>{{ $t('home.incompleteTitle') }}</h2>
      <p class="mt-2 text-muted">{{ $t('home.incompleteText') }}</p>
      <v-btn :to="{ name: 'welcome' }" color="primary" class="mt-5">{{ $t('home.complete') }}</v-btn>
    </section>

    <section v-else-if="player" class="card mt-8">
      <UserAvatar :user="session.user" :size="72" class="ring-3 ring-surface" />
      <p class="grow text-xl font-bold">{{ session.user.firstName }} {{ session.user.lastName }}</p>
      <dl>
        <div>
          <dt>{{ $t('home.level') }}</dt>
          <dd>{{ $n(player.level!, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }}</dd>
        </div>
        <div>
          <dt>{{ $t('home.side') }}</dt>
          <dd>{{ $t(`side.${player.preferredSide}`) }}</dd>
        </div>
      </dl>
      <v-btn :to="{ name: 'profile' }" variant="outlined">{{ $t('home.edit') }}</v-btn>
    </section>

    <!-- Last, because it may be empty: nothing above moves when it arrives. -->
    <section v-if="invitations.length > 0" class="mt-8">
      <h2 class="mb-3">{{ $t('bookings.pending') }}</h2>
      <BookingRow v-for="match in invitations" :key="match.id" :booking="match" class="mb-3" />
    </section>
  </div>
</template>

<style scoped>
/* Phones: the main action across, the other two side by side. */
.actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
.actions > :first-child,
.actions > :nth-child(4) {
  grid-column: 1 / -1;
}
@media (min-width: 640px) {
  .actions {
    display: flex;
    flex-wrap: wrap;
  }
}
.overdue {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin-top: 24px;
  padding: 16px 20px;
  border-radius: var(--radius-sm);
  background: var(--c-danger-bg);
  color: var(--c-on-danger-bg);
}
.card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 20px 28px;
  padding: 24px;
  border-radius: var(--radius-sm);
  background: var(--c-brand);
  color: var(--c-on-brand);
}
dl {
  display: flex;
  gap: 28px;
  margin: 0;
}
dt {
  font-size: 0.875rem;
  opacity: 0.85;
}
dd {
  margin: 0;
  font-size: 1.375rem;
  font-weight: 750;
}
</style>
