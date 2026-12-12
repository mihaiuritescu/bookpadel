<script setup lang="ts">
import { formatTime, type AppNotification } from '@bookpadel/shared';
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { inboxApi } from '@/api/social.ts';
import ListSkeleton from '@/components/ListSkeleton.vue';
import LoadState from '@/components/LoadState.vue';
import { useFormat } from '@/composables/useFormat.ts';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';
import { useLive } from '@/composables/useLive.ts';
import { useLiveStore } from '@/stores/live.ts';

const { t } = useI18n();
const { day, ago, price } = useFormat();
const live = useLiveStore();
const { data: notifications, failed, load } = useKeyedLoad(() => 'all', inboxApi.notifications);
useLive('notification', () => void load());
useLive('resync', () => void load());

// Seeing the list is reading it, but new ones stay marked until people leave the page.
const fresh = ref(new Set<string>());
watch(notifications, async (list) => {
  const unread = list?.filter((item) => !item.isRead).map((item) => item.id) ?? [];
  if (unread.length === 0) return;
  fresh.value = new Set([...fresh.value, ...unread]);
  await inboxApi.markRead(unread).catch(() => {});
  live.refreshCounts();
});

const text = (item: AppNotification) =>
  t(`notifications.types.${item.type}`, {
    amount: price(item.amount ?? 0),
    name: item.actor?.name ?? t(item.type === 'match_cancelled' ? 'notifications.club' : 'notifications.someone'),
  });
function target(item: AppNotification) {
  // After these the match can no longer be opened.
  if (item.type === 'match_removed' || item.type === 'match_rejected') return { name: 'matches' };
  if (item.match) return { name: 'booking', params: { id: item.match.id } };
  return item.actor ? { name: 'player', params: { id: item.actor.id } } : { name: 'friends' };
}
</script>

<template>
  <div class="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
    <h1 class="mb-4">{{ $t('titles.notifications') }}</h1>
    <LoadState v-if="!notifications" :failed="failed" @retry="load"><ListSkeleton :rows="6" /></LoadState>
    <p v-else-if="notifications.length === 0" class="text-muted">{{ $t('notifications.empty') }}</p>
    <ul v-else class="m-0 list-none p-0">
      <li v-for="item in notifications" :key="item.id">
        <RouterLink :to="target(item)" class="item" :class="{ fresh: fresh.has(item.id) }">
          <strong class="block">{{ text(item) }}</strong>
          <span class="block text-muted">
            <template v-if="item.match">{{ item.match.clubName }}, {{ day(item.match.date) }}, {{ formatTime(item.match.start) }} · </template>{{ ago(item.createdAt) }}
          </span>
        </RouterLink>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.item {
  display: block;
  padding: 14px 12px;
  border-bottom: 1px solid var(--color-line);
  color: inherit;
  text-decoration: none;
}
.item:hover {
  background: #e7efea;
}
.fresh {
  background: #fff;
}
.item:focus-visible {
  outline: 3px solid var(--color-turf);
}
</style>
