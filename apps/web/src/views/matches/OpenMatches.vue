<script setup lang="ts">
import { addDays, COUNTIES, DEFAULT_TIMEZONE, type County, type Match } from '@bookpadel/shared';
import { computed, ref, watch } from 'vue';
import { matchApi } from '@/api/social.ts';
import BookingRow from '@/components/booking/BookingRow.vue';
import LoadState from '@/components/LoadState.vue';
import LoadStatus from '@/components/LoadStatus.vue';
import { useToday } from '@/composables/useToday.ts';
import { useSessionStore } from '@/stores/session.ts';

const session = useSessionStore();
const today = useToday(DEFAULT_TIMEZONE);
const hasLevel = computed(() => typeof session.user?.player?.level === 'number');
const filters = ref({ county: '' as County | '', date: '', onlyMine: true });

const matches = ref<Match[]>();
const page = ref(0);
const hasMore = ref(false);
const state = ref<'loading' | 'more' | 'ready' | 'failed'>('loading');
let latest = 0;

async function search(nextPage = 1) {
  const mine = ++latest;
  const { county, date, onlyMine } = filters.value;
  state.value = nextPage === 1 ? 'loading' : 'more';
  try {
    const found = await matchApi.open({
      county: county || undefined,
      date: date || undefined,
      anyLevel: onlyMine ? 'false' : 'true',
      page: nextPage,
    });
    if (mine !== latest) return;
    matches.value = nextPage === 1 ? found.matches : [...(matches.value ?? []), ...found.matches];
    page.value = nextPage;
    hasMore.value = found.hasMore;
    state.value = 'ready';
  } catch {
    if (mine !== latest) return;
    matches.value = undefined;
    hasMore.value = false;
    state.value = 'failed';
  }
}
watch(filters, () => search(), { deep: true, immediate: true });
</script>

<template>
  <div class="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
    <h1>{{ $t('titles.matches') }}</h1>
    <p class="mt-2 text-muted">{{ $t('openMatches.lead') }}</p>
    <div class="filters mt-5">
      <div class="grid grid-cols-2 gap-2">
        <label>
          <span class="visually-hidden">{{ $t('search.county') }}</span>
          <select v-model="filters.county" class="select h-12! w-full">
            <option value="">{{ $t('search.anyCounty') }}</option>
            <option v-for="(label, code) in COUNTIES" :key="code" :value="code">{{ label }}</option>
          </select>
        </label>
        <label>
          <span class="visually-hidden">{{ $t('search.date') }}</span>
          <input v-model="filters.date" type="date" class="select h-12! w-full" :min="today" :max="addDays(today, 90)" />
        </label>
      </div>
      <div class="mt-1 flex min-h-14 flex-wrap items-center justify-between">
        <v-switch v-if="hasLevel" v-model="filters.onlyMine" :label="$t('openMatches.myLevel')" color="primary" hide-details />
        <v-btn v-if="filters.date" variant="text" @click="filters.date = ''">{{ $t('openMatches.clearDate') }}</v-btn>
      </div>
    </div>
    <div class="mb-3" />

    <LoadStatus :busy="state === 'loading'" />
    <LoadState v-if="!matches" :failed="state === 'failed'" @retry="search()">
      <div class="flex flex-col gap-3"><BookingRow v-for="row in 4" :key="row" :booking="null" /></div>
    </LoadState>
    <p v-else-if="matches.length === 0" class="text-muted" :class="{ stale: state === 'loading' }">{{ $t('openMatches.empty') }}</p>
    <ul v-else class="m-0 flex list-none flex-col gap-3 p-0" :class="{ stale: state === 'loading' }" :inert="state === 'loading'">
      <li v-for="match in matches" :key="match.id"><BookingRow :booking="match" /></li>
    </ul>
    <v-btn v-if="hasMore" variant="outlined" color="primary" class="mt-5" :loading="state === 'more'" @click="search(page + 1)">{{ $t('openMatches.more') }}</v-btn>
  </div>
</template>

<style scoped>
.filters {
  padding: 12px 12px 4px;
  border-radius: var(--radius-lg);
  background: var(--c-surface);
}
</style>
