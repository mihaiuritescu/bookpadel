<script setup lang="ts">
import {
  addDays,
  COUNTIES,
  DEFAULT_TIMEZONE,
  type ClubCard,
  type County,
  type CourtType,
} from '@bookpadel/shared';
import { mdiMagnify } from '@mdi/js';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { bookingApi } from '@/api/bookings.ts';
import ClubResult from '@/components/booking/ClubResult.vue';
import LoadState from '@/components/LoadState.vue';
import LoadStatus from '@/components/LoadStatus.vue';
import { useToday } from '@/composables/useToday.ts';
import { useSessionStore } from '@/stores/session.ts';

const today = useToday(DEFAULT_TIMEZONE);
const route = useRoute();
const router = useRouter();
const session = useSessionStore();
const isPlayer = computed(() => session.user?.role === 'player');

const text = (key: string) => (typeof route.query[key] === 'string' ? (route.query[key] as string) : '');
const filters = ref({
  q: text('q'),
  county: (text('county') in COUNTIES ? text('county') : '') as County | '',
  type: (['single', 'double'].includes(text('type')) ? text('type') : '') as CourtType | '',
  date: text('date') >= today.value ? text('date') : today.value,
  favourites: text('favourites') === '1',
});

// A day that has passed cannot be booked: move on with the clock.
watch(today, (now) => {
  if (filters.value.date < now) filters.value.date = now;
});

const clubs = ref<ClubCard[]>([]);
const page = ref(0);
const hasMore = ref(false);
const state = ref<'loading' | 'ready' | 'failed'>('loading');
/** True while a new search will replace the list, not while more is added to it. */
const isReplacing = ref(false);
const failedPage = ref(1);
/** What the results on screen were searched with. */
const shown = ref({ date: filters.value.date, type: filters.value.type, favourites: false });
let latest = 0;

async function search(nextPage = 1) {
  const mine = ++latest;
  const { q, county, type, date, favourites } = filters.value;
  state.value = 'loading';
  isReplacing.value = nextPage === 1;
  try {
    const found = await bookingApi.searchClubs({
      q: q.trim() || undefined,
      county: county || undefined,
      type: type || undefined,
      date,
      favourites: favourites && isPlayer.value ? '1' : undefined,
      page: nextPage,
    });
    if (mine !== latest) return;
    clubs.value = nextPage === 1 ? found.clubs : [...clubs.value, ...found.clubs];
    page.value = nextPage;
    shown.value = { date: found.date, type, favourites: favourites && isPlayer.value };
    isReplacing.value = false;
    hasMore.value = found.hasMore;
    state.value = 'ready';
  } catch {
    if (mine !== latest) return;
    state.value = 'failed';
    failedPage.value = nextPage;
    // Old results would look like the answer to the new search.
    if (nextPage === 1) clubs.value = [];
  }
}

// The next page is fetched when the end of the list comes near the screen.
const end = ref<HTMLElement | null>(null);
const watcher =
  typeof IntersectionObserver === 'undefined'
    ? null
    : new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting) && hasMore.value && state.value === 'ready') void search(page.value + 1);
        },
        { rootMargin: '400px 0px' },
      );
// A new observation reports at once whether the end is in view, so a page that did not fill the screen is followed by the next.
watch(
  [end, () => clubs.value.length, state],
  async () => {
    await nextTick();
    watcher?.disconnect();
    if (end.value && state.value === 'ready') watcher?.observe(end.value);
  },
  { flush: 'post' },
);
onBeforeUnmount(() => watcher?.disconnect());

// Waits for a pause in typing. The address keeps the filters for the back button.
let timer: ReturnType<typeof setTimeout> | undefined;
watch(
  filters,
  (value, previous) => {
    clearTimeout(timer);
    if (!value.date) value.date = today.value;
    const entries = Object.entries(value)
      .filter(([key, item]) => item && !(key === 'date' && item === today.value))
      .map(([key, item]) => [key, item === true ? '1' : item]);
    const apply = () => {
      void router.replace({ query: Object.fromEntries(entries) });
      void search();
    };
    if (previous) timer = setTimeout(apply, 300);
    else void search();
  },
  { deep: true, immediate: true },
);
</script>

<template>
  <div class="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
    <h1>{{ $t('search.title') }}</h1>
    <form class="filters" role="search" @submit.prevent="search()">
      <v-text-field v-model="filters.q" :label="$t('search.query')" :prepend-inner-icon="mdiMagnify" type="search" hide-details />
      <label>
        <span class="visually-hidden">{{ $t('search.county') }}</span>
        <select v-model="filters.county" class="select">
          <option value="">{{ $t('search.anyCounty') }}</option>
          <option v-for="(label, code) in COUNTIES" :key="code" :value="code">{{ label }}</option>
        </select>
      </label>
      <label>
        <span class="visually-hidden">{{ $t('search.type') }}</span>
        <select v-model="filters.type" class="select">
          <option value="">{{ $t('search.anyType') }}</option>
          <option value="double">{{ $t('court.type.double') }}</option>
          <option value="single">{{ $t('court.type.single') }}</option>
        </select>
      </label>
      <label>
        <span class="visually-hidden">{{ $t('search.date') }}</span>
        <input v-model="filters.date" type="date" class="select" :min="today" :max="addDays(today, 90)" />
      </label>
    </form>
    <v-switch v-if="isPlayer" v-model="filters.favourites" :label="$t('favourites.only')" color="primary" class="mt-2" hide-details />

    <LoadStatus :busy="state === 'loading'" />
    <!-- New filters keep the old results in place, dimmed, until the new ones are here. -->
    <ul v-if="clubs.length > 0" class="results" :class="{ stale: isReplacing }" :inert="isReplacing">
      <li v-for="club in clubs" :key="club.id">
        <ClubResult :club="club" :date="shown.date" :type="shown.type" @favourite="club.isFavourite = $event" />
      </li>
    </ul>
    <p v-else-if="state === 'ready'" class="mt-8 text-muted">{{ $t(shown.favourites ? 'favourites.empty' : 'search.empty') }}</p>
    <LoadState v-if="state === 'failed' || (clubs.length === 0 && page === 0)" :failed="state === 'failed'" class="mt-7" @retry="search(failedPage)">
      <ClubResult v-for="row in 3" :key="row" :club="null" date="" type="" />
    </LoadState>
    <div v-if="hasMore && state !== 'failed'" ref="end" class="more" aria-hidden="true">
      <ClubResult v-if="state === 'loading' && !isReplacing" :club="null" date="" type="" />
    </div>
  </div>
</template>

<style scoped>
.filters {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-top: 20px;
}
.filters > :first-child,
.filters > :last-child {
  grid-column: 1 / -1;
}
.filters .select {
  width: 100%;
  height: 56px;
}
@media (min-width: 800px) {
  .filters {
    grid-template-columns: 2fr 1.2fr 1.2fr 1fr;
  }
  .filters > * {
    grid-column: auto !important;
  }
}
.more {
  min-height: 1px;
}
.results {
  display: grid;
  gap: 16px;
  margin: 24px 0 0;
  padding: 0;
  list-style: none;
}
</style>
