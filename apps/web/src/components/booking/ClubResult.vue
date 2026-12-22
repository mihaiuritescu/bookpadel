<script setup lang="ts">
import { COUNTIES, formatTime, type ClubCard, type CourtType } from '@bookpadel/shared';
import CourtMark from '@/components/CourtMark.vue';
import FavouriteButton from '@/components/booking/FavouriteButton.vue';
import Skel from '@/components/Skel.vue';
import { useFormat } from '@/composables/useFormat.ts';

const TIMES_SHOWN = 8;
const props = defineProps<{
  /** Null shows a placeholder of the same size. */
  club: ClubCard | null;
  date: string;
  type: CourtType | '';
}>();
defineEmits<{ favourite: [isFavourite: boolean] }>();
const { price } = useFormat();

const toClub = (club: ClubCard, start?: number) => ({
  name: 'club-page',
  params: { id: club.id },
  query: {
    date: props.date,
    ...(props.type && { type: props.type }),
    ...(start !== undefined && { start: String(start) }),
  },
});
</script>

<template>
  <div v-if="!club" class="club">
    <Skel height="144px" />
    <div>
      <h2><Skel width="min(11em, 80%)" /></h2>
      <p class="mt-1"><Skel width="7em" /></p>
      <p class="mt-1"><Skel width="min(19em, 95%)" /></p>
      <div class="mt-3 flex flex-wrap gap-2"><Skel v-for="time in TIMES_SHOWN + 1" :key="time" width="60px" height="40px" /></div>
    </div>
  </div>
  <div v-else class="club linked">
    <div class="cover">
      <img v-if="club.coverUrl" :src="club.coverUrl" alt="" loading="lazy" />
      <CourtMark v-else type="double" />
    </div>
    <div class="min-w-0">
      <div class="flex items-start justify-between gap-2">
        <h2><RouterLink :to="toClub(club)" class="name">{{ club.name }}</RouterLink></h2>
        <FavouriteButton :club="club" class="relative z-10 -mt-2 -me-2 shrink-0" @changed="$emit('favourite', $event)" />
      </div>
      <p class="mt-1 text-muted">
        {{ club.city }}<template v-if="club.city !== COUNTIES[club.county]">, {{ COUNTIES[club.county] }}</template>
      </p>
      <p class="mt-1">
        <template v-if="club.courts.double">{{ $t('search.doubles', club.courts.double) }}</template>
        <template v-if="club.courts.double && club.courts.single">, </template>
        <template v-if="club.courts.single">{{ $t('search.singles', club.courts.single) }}</template>
        <template v-if="club.priceFrom !== null"> · {{ $t('search.priceFrom', { price: price(club.priceFrom) }) }}</template>
      </p>
      <div v-if="club.starts.length > 0" class="mt-3 flex flex-wrap gap-2">
        <RouterLink v-for="start in club.starts.slice(0, TIMES_SHOWN)" :key="start" :to="toClub(club, start)" class="time">
          {{ formatTime(start) }}
        </RouterLink>
        <RouterLink v-if="club.starts.length > TIMES_SHOWN" :to="toClub(club)" class="time" :aria-label="$t('search.allTimes', { club: club.name })">
          {{ $t('search.moreTimes', { n: club.starts.length - TIMES_SHOWN }) }}
        </RouterLink>
      </div>
      <p v-else class="mt-3 min-h-10 text-muted">{{ $t('search.noTimes') }}</p>
    </div>
  </div>
</template>

<style scoped>
.club {
  position: relative;
  display: grid;
  gap: 14px 24px;
  padding: 16px;
  border-radius: var(--radius-lg);
  background: var(--c-surface);
}
/* The placeholders of a list that is still arriving. */
.club + .club {
  margin-top: 16px;
}
@media (min-width: 640px) {
  .club {
    grid-template-columns: 220px 1fr;
  }
}
div.cover {
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  height: 144px;
  border-radius: var(--radius-md);
  background: var(--c-surface-strong);
}
.cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.name {
  color: inherit;
  text-decoration: none;
  overflow-wrap: anywhere;
}
/* The whole card opens the club; the times and the heart sit above this and keep their own jobs. */
.name::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: var(--radius-lg);
}
.linked {
  transition: transform var(--motion-base) var(--motion-ease), box-shadow var(--motion-base) var(--motion-ease);
}
.linked:has(.name:hover),
.linked:has(.name:focus-visible) {
  box-shadow: var(--shadow-2);
}
@media (prefers-reduced-motion: no-preference) {
  .linked:has(.name:hover) {
    transform: translateY(-3px);
  }
}
.linked:has(.name:hover) .name {
  text-decoration: underline;
}
.linked:has(.name:hover) {
  cursor: pointer;
}
.linked:has(.name:focus-visible) {
  outline: 3px solid var(--c-focus);
  outline-offset: 2px;
}
.time {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 60px;
  height: 40px;
  padding-inline: 12px;
  border-radius: var(--radius-pill);
  background: var(--c-surface-variant);
  color: var(--c-text);
  font-variant-numeric: tabular-nums;
  font-weight: 650;
  text-decoration: none;
}
.time:hover {
  background: var(--c-brand);
  color: var(--c-on-brand);
}
.time:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: 2px;
}
</style>
