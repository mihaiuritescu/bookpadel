<script setup lang="ts">
import { CLUB_STATUSES, COUNTIES, type ClubStatus } from '@bookpadel/shared';
import { ref } from 'vue';
import { adminApi } from '@/api/clubs.ts';
import ListSkeleton from '@/components/ListSkeleton.vue';
import LoadState from '@/components/LoadState.vue';
import StatusChip from '@/components/StatusChip.vue';
import { useFormat } from '@/composables/useFormat.ts';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';

const { date } = useFormat();
const status = ref<ClubStatus | ''>('pending');
const { data: clubs, failed, load } = useKeyedLoad(
  () => status.value,
  () => adminApi.clubs(status.value || undefined),
);
</script>

<template>
  <div class="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <h1>{{ $t('admin.title') }}</h1>
      <select v-model="status" class="select" :aria-label="$t('admin.title')">
        <option v-for="option in CLUB_STATUSES" :key="option" :value="option">{{ $t(`clubStatus.${option}`) }}</option>
        <option value="">{{ $t('admin.all') }}</option>
      </select>
    </div>
    <div class="mt-6">
      <LoadState v-if="!clubs" :failed="failed" @retry="load"><ListSkeleton :rows="4" /></LoadState>
      <p v-else-if="clubs.length === 0" class="text-muted">{{ $t('admin.empty') }}</p>
      <ul v-else class="m-0 grid list-none gap-2.5 p-0">
        <li v-for="club in clubs" :key="club.id">
          <RouterLink :to="{ name: 'admin-club', params: { id: club.id } }" class="club">
            <span class="min-w-0 grow">
              <strong class="block wrap-anywhere">{{ club.name }}</strong>
              <span class="text-muted">
                {{ club.city }}, {{ COUNTIES[club.county] }}
                <template v-if="club.submittedAt"> · {{ $t('admin.submitted', { date: date(club.submittedAt) }) }}</template>
              </span>
            </span>
            <StatusChip :status="club.status" />
          </RouterLink>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.club {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  padding: 16px 20px;
  border-radius: var(--radius-lg);
  background: var(--c-surface);
  color: inherit;
  text-decoration: none;
}
.club:hover {
  box-shadow: inset 0 0 0 2px var(--c-focus);
}
.club:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: 2px;
}
</style>
