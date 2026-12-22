<script setup lang="ts">
import { COUNTIES, WEEKDAYS } from '@bookpadel/shared';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { bookingApi } from '@/api/bookings.ts';
import BookingPanel from '@/components/booking/BookingPanel.vue';
import ClubMap from '@/components/club/ClubMap.vue';
import AvatarStack from '@/components/ui/AvatarStack.vue';
import BentoTile from '@/components/ui/BentoTile.vue';
import BookingPanelSkeleton from '@/components/booking/BookingPanelSkeleton.vue';
import ClubRanking from '@/components/booking/ClubRanking.vue';
import FavouriteButton from '@/components/booking/FavouriteButton.vue';
import LoadState from '@/components/LoadState.vue';
import Skel from '@/components/Skel.vue';
import { useFormat } from '@/composables/useFormat.ts';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';
import { useSessionStore } from '@/stores/session.ts';

const props = defineProps<{ id: string }>();
const { weekday, range } = useFormat();
const { t } = useI18n();
const session = useSessionStore();
const { data: club, failed, load, set } = useKeyedLoad(() => props.id, bookingApi.club);
const setFavourite = (isFavourite: boolean) => club.value && set({ ...club.value, isFavourite });

const mapUrl = computed(() => {
  const place = club.value && `${club.value.name}, ${club.value.address}, ${club.value.city}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place ?? '')}`;
});
const friendsText = computed(() => {
  const friends = club.value?.friendsHere ?? [];
  const [name, other] = friends.map((friend) => friend.firstName);
  if (friends.length === 1) return t('book.friendsHereOne', { name });
  if (friends.length === 2) return t('book.friendsHereTwo', { name, other });
  return t('book.friendsHereMany', { name, other, n: friends.length - 2 });
});
const week = computed(() =>
  WEEKDAYS.map((day) => ({
    day,
    hours: club.value?.hours.filter((interval) => interval.weekday === day).map(range).join(', '),
  })),
);
</script>

<template>
  <div class="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
    <LoadState v-if="!club" :failed="failed" @retry="load">
      <h1><Skel width="min(11em, 90%)" /></h1>
      <p class="mt-2"><Skel width="min(22em, 95%)" /><br /><Skel width="6em" /></p>
      <BookingPanelSkeleton class="mt-8" />
    </LoadState>
    <template v-else>
      <div class="flex items-start justify-between gap-2">
        <h1 class="wrap-anywhere">{{ club.name }}</h1>
        <FavouriteButton :club="club" class="shrink-0" @changed="setFavourite" />
      </div>
      <p class="mt-2 text-muted">
        {{ club.address }}, {{ club.city }}<template v-if="club.city !== COUNTIES[club.county]">, {{ COUNTIES[club.county] }}</template>
        <a :href="mapUrl" target="_blank" rel="noopener noreferrer" class="link block w-max">{{ $t('book.map') }}</a>
      </p>
      <p v-if="club.friendsHere.length > 0" class="friends" data-testid="friends-here">
        <AvatarStack :users="club.friendsHere" :size="32" />
        <span>{{ friendsText }}</span>
      </p>
      <BookingPanel :key="club.id" :club="club" class="mt-8" />

      <!-- Below the booking: not every club has photos, and the hours must not move. -->
      <div v-if="club.photos.length > 0" class="photos">
        <img v-for="(photo, index) in club.photos" :key="photo.id" :src="photo.url" :alt="$t('club.details.photoAlt', { n: index + 1 })" />
      </div>
      <BentoTile v-if="club.location" as="section" class="where">
        <ClubMap :location="club.location" :label="$t('club.details.mapLabel')" />
        <a :href="mapUrl" target="_blank" rel="noopener noreferrer" class="link mt-3 block w-max">{{ $t('book.map') }}</a>
      </BentoTile>
      <div class="about">
        <BentoTile as="section">
          <p v-if="club.description" class="mb-6 max-w-prose wrap-anywhere whitespace-pre-line">{{ club.description }}</p>
          <template v-if="club.amenities.length > 0">
            <h2>{{ $t('book.amenities') }}</h2>
            <p class="mt-2">{{ club.amenities.map((amenity) => $t(`amenities.${amenity}`)).join(', ') }}</p>
          </template>
          <h2 class="mt-6">{{ $t('book.contact') }}</h2>
          <p class="mt-2">
            {{ club.phone }}
            <a v-if="club.website" :href="club.website" target="_blank" rel="noopener noreferrer nofollow" class="link block wrap-anywhere">{{ club.website }}</a>
          </p>
        </BentoTile>
        <BentoTile as="section">
          <h2>{{ $t('book.hours') }}</h2>
          <dl>
            <template v-for="{ day, hours } in week" :key="day">
              <dt>{{ weekday(day, 'long') }}</dt>
              <dd>{{ hours || $t('book.closed') }}</dd>
            </template>
          </dl>
        </BentoTile>
      </div>
      <ClubRanking v-if="session.user?.role === 'player'" :key="club.id" :club-id="club.id" class="mt-12" />
    </template>
  </div>
</template>

<style scoped>
.photos {
  display: flex;
  gap: 8px;
  margin-top: 48px;
  overflow-x: auto;
  scroll-snap-type: x proximity;
}
.photos img {
  flex: none;
  /* A fixed shape, so photos do not push each other around as they load. */
  aspect-ratio: 3 / 2;
  height: clamp(180px, 34vw, 300px);
  background: var(--c-surface-strong);
  border-radius: var(--radius-md);
  object-fit: cover;
  scroll-snap-align: start;
}
.friends {
  display: flex;
  align-items: center;
  gap: 12px;
  width: max-content;
  max-width: 100%;
  margin-top: 16px;
  padding: 6px 16px 6px 8px;
  border-radius: var(--radius-pill);
  background: var(--c-surface);
  font-weight: 600;
}
.where {
  margin-top: 32px;
}
.about {
  display: grid;
  gap: 16px;
  margin-top: 32px;
}
@media (min-width: 800px) {
  .about {
    grid-template-columns: 3fr 2fr;
    align-items: start;
  }
}
dl {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 6px 24px;
  margin: 10px 0 0;
  font-variant-numeric: tabular-nums;
}
dt::first-letter {
  text-transform: uppercase;
}
dd {
  margin: 0;
}
</style>
