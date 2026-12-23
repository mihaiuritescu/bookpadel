<script setup lang="ts">
import { addDays, DEFAULT_TIMEZONE, formatTime, type ClubCard } from '@bookpadel/shared';
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { bookingApi } from '@/api/bookings.ts';
import BentoTile from '@/components/ui/BentoTile.vue';
import CourtArt from '@/components/ui/CourtArt.vue';
import SlotChip from '@/components/ui/SlotChip.vue';
import TimeHero from '@/components/ui/TimeHero.vue';
import Skel from '@/components/Skel.vue';
import { useFormat } from '@/composables/useFormat.ts';
import { useToday } from '@/composables/useToday.ts';

const CLUBS_SHOWN = 3;
const TIMES_SHOWN = 4;
const today = useToday(DEFAULT_TIMEZONE);
const { price, day: weekdayDate } = useFormat();
const { t } = useI18n();

/** How far ahead to look for a free court when there is none today. */
const DAYS_AHEAD = 14;

// What is free, from the same search as the Clubs page: real clubs, real hours. Today if there is anything
// left today, else the first day that has something.
const clubs = ref<ClubCard[]>([]);
const day = ref(today.value);
const state = ref<'loading' | 'ready' | 'failed'>('loading');
onMounted(async () => {
  try {
    for (let ahead = 0; ahead <= DAYS_AHEAD; ahead++) {
      const date = addDays(today.value, ahead);
      const found = (await bookingApi.searchClubs({ date, page: 1 })).clubs.filter((club) => club.starts.length > 0);
      if (found.length > 0) {
        clubs.value = found;
        day.value = date;
        break;
      }
    }
    state.value = 'ready';
  } catch {
    state.value = 'failed';
  }
});

const heading = computed(() => {
  if (day.value === today.value) return t('landing.firstFree');
  if (day.value === addDays(today.value, 1)) return t('landing.firstFreeTomorrow');
  return t('landing.firstFreeOn', { day: weekdayDate(day.value) });
});

const shown = computed(() => clubs.value.slice(0, CLUBS_SHOWN));
/** The earliest hour that is still free, at whichever club has it. */
const first = computed(() => {
  let best: { club: ClubCard; start: number } | undefined;
  for (const club of clubs.value) {
    const start = Math.min(...club.starts);
    if (!best || start < best.start) best = { club, start };
  }
  return best;
});
const toClub = (club: ClubCard, start?: number) => ({
  name: 'club-page' as const,
  params: { id: club.id },
  query: { date: day.value, ...(start !== undefined && { start: String(start) }) },
});
</script>

<template>
  <div class="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
    <div class="hero-grid">
      <BentoTile tone="raised" class="intro">
        <h1 class="headline">{{ $t('landing.title') }}</h1>
        <p class="mt-5 max-w-prose text-lg">{{ $t('landing.lead') }}</p>
        <div class="mt-7 flex flex-wrap gap-3">
          <v-btn :to="{ name: 'clubs' }" color="secondary" size="large">{{ $t('landing.cta') }}</v-btn>
          <v-btn :to="{ name: 'register', query: { type: 'club' } }" variant="outlined" color="primary" size="large">
            {{ $t('landing.clubCta') }}
          </v-btn>
        </div>
      </BentoTile>

      <BentoTile tone="ball" class="now" :aria-busy="state === 'loading'">
        <h2>{{ heading }}</h2>
        <template v-if="state === 'loading'">
          <Skel height="5.5rem" width="70%" class="mt-4" />
          <Skel height="1.5rem" width="50%" class="mt-3" />
        </template>
        <template v-else-if="first">
          <TimeHero class="mt-3" :time="formatTime(first.start)" :caption="first.club.name" />
          <v-btn :to="toClub(first.club, first.start)" class="book mt-5" size="large">{{ $t('landing.book') }}</v-btn>
        </template>
        <p v-else class="mt-4 text-lg">{{ $t(state === 'failed' ? 'landing.unavailable' : 'landing.noneSoon') }}</p>
        <CourtArt class="art" />
      </BentoTile>
    </div>

    <div v-if="shown.length > 0" class="clubs mt-4">
      <BentoTile v-for="club in shown" :key="club.id" as="section">
        <h2 class="text-lg">
          <RouterLink :to="toClub(club)" class="name">{{ club.name }}</RouterLink>
        </h2>
        <p class="mt-1 text-muted">
          {{ club.city }}<template v-if="club.priceFrom !== null"> · {{ $t('search.priceFrom', { price: price(club.priceFrom) }) }}</template>
        </p>
        <div class="mt-4 flex flex-wrap gap-2">
          <SlotChip v-for="start in club.starts.slice(0, TIMES_SHOWN)" :key="start" :time="formatTime(start)" :to="toClub(club, start)" />
        </div>
      </BentoTile>
    </div>

    <div class="mt-4 grid gap-4 md:grid-cols-2">
      <BentoTile as="section">
        <h2>{{ $t('landing.playersTitle') }}</h2>
        <p class="mt-2 max-w-prose text-muted">{{ $t('landing.playersText') }}</p>
      </BentoTile>
      <BentoTile as="section" tone="brand">
        <h2>{{ $t('landing.clubsTitle') }}</h2>
        <p class="mt-2 max-w-prose">{{ $t('landing.clubsText') }}</p>
      </BentoTile>
    </div>
  </div>
</template>

<style scoped>
.hero-grid {
  display: grid;
  gap: 16px;
}
@media (min-width: 900px) {
  .hero-grid {
    grid-template-columns: 3fr 2fr;
  }
}
.clubs {
  display: grid;
  gap: 16px;
  grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
}
.intro {
  padding: clamp(24px, 4vw, 44px);
}
.headline {
  font-size: clamp(2.25rem, 1.4rem + 3.6vw, 4rem);
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.04em;
}
.now {
  position: relative;
  overflow: hidden;
  padding: clamp(24px, 3vw, 32px);
}
.now > :not(.art) {
  position: relative;
  z-index: 1;
}
.art {
  position: absolute;
  right: -12%;
  bottom: -8%;
  width: 60%;
  opacity: 0.2;
  pointer-events: none;
}
/* A lime button would vanish on a lime tile: the tile's own text colour is its ground. */
.book {
  background: var(--c-on-ball);
  color: var(--c-ball);
}
.name {
  /* A bigger target than the words, without moving them. */
  display: inline-block;
  padding-block: 10px;
  margin-block: -10px;
  color: inherit;
  text-decoration: none;
}
.name:hover {
  text-decoration: underline;
}
</style>
