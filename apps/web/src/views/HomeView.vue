<script setup lang="ts">
import { computed } from 'vue';
import { bookingApi } from '@/api/bookings.ts';
import BookingRow from '@/components/booking/BookingRow.vue';
import BentoTile from '@/components/ui/BentoTile.vue';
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
  <div v-if="session.user" class="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
    <h1>{{ $t('home.greeting', { name: session.user.firstName }) }}</h1>

    <section v-if="live.counts.overdueBookingId" class="overdue">
      <p class="grow font-semibold">{{ $t('pay.overdue') }}</p>
      <v-btn :to="{ name: 'booking', params: { id: live.counts.overdueBookingId } }" color="error">{{ $t('pay.goToOverdue') }}</v-btn>
    </section>

    <div class="bento mt-6">
      <BentoTile as="section" class="next">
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
      </BentoTile>

      <BentoTile v-if="isIncomplete" as="section" tone="ball" class="side">
        <h2>{{ $t('home.incompleteTitle') }}</h2>
        <p class="mt-2">{{ $t('home.incompleteText') }}</p>
        <v-btn :to="{ name: 'welcome' }" class="mt-5 on-ball" size="large">{{ $t('home.complete') }}</v-btn>
      </BentoTile>

      <BentoTile v-else-if="player" as="section" tone="brand" class="side card">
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
        <v-btn :to="{ name: 'profile' }" variant="outlined" class="on-brand">{{ $t('home.edit') }}</v-btn>
      </BentoTile>

      <!-- Last, because it may be empty: nothing above moves when it arrives. -->
      <BentoTile v-if="invitations.length > 0" as="section" class="invites">
        <h2 class="mb-3">{{ $t('bookings.pending') }}</h2>
        <BookingRow v-for="match in invitations" :key="match.id" :booking="match" class="mb-3" />
      </BentoTile>
    </div>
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
  border-radius: var(--radius-md);
  background: var(--c-danger-bg);
  color: var(--c-on-danger-bg);
}
.bento {
  display: grid;
  gap: 16px;
}
@media (min-width: 900px) {
  .bento {
    grid-template-columns: 3fr 2fr;
    align-items: start;
  }
  .invites {
    grid-column: 1 / -1;
  }
}
.next {
  padding: clamp(20px, 3vw, 28px);
}
/* Phones: the booking's text needs the width it had before the tile, or the club's name wraps and the page jumps. */
@media (max-width: 639px) {
  .next {
    padding: 14px;
  }
  .next :deep(.row) {
    gap: 12px;
    padding: 10px;
  }
  .next :deep(.date) {
    flex-basis: 52px;
  }
}
/* A booking on a white tile is a step lighter than the tile. */
.next :deep(.row) {
  background: var(--c-surface-variant);
}
.card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 20px 28px;
}
/* On a coloured tile a button takes the tile's own colours: the theme's accent would vanish into it. */
.on-ball {
  background: var(--c-on-ball);
  color: var(--c-ball);
}
.on-brand {
  color: inherit;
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
