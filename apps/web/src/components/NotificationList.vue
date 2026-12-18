<script setup lang="ts">
import { formatTime, type AppNotification } from '@bookpadel/shared';
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { inboxApi } from '@/api/social.ts';
import ListSkeleton from '@/components/ListSkeleton.vue';
import LoadState from '@/components/LoadState.vue';
import { useFormat } from '@/composables/useFormat.ts';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';
import { usePersonName } from '@/composables/usePersonName.ts';
import { useLive } from '@/composables/useLive.ts';
import { useLiveStore } from '@/stores/live.ts';

/** Shown only while the bell's dropdown or panel is open, so opening it is reading it. */
defineEmits<{ navigate: [] }>();
const { t } = useI18n();
const { day, ago, price } = useFormat();
const { nameOr } = usePersonName();
const live = useLiveStore();
const { data: notifications, failed, load } = useKeyedLoad(() => 'all', inboxApi.notifications);
useLive('notification', () => void load());
useLive('resync', () => void load());

// New ones stay marked until the list is closed.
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
    club: item.waitlist?.clubName ?? '',
    name: item.actor ? nameOr(item.actor.name) : t(item.type === 'match_cancelled' ? 'notifications.club' : 'notifications.someone'),
  });
function target(item: AppNotification) {
  // After these the match can no longer be opened.
  if (item.type === 'match_removed' || item.type === 'match_rejected') return { name: 'matches' };
  if (item.waitlist) {
    const { clubId, date, start, duration } = item.waitlist;
    return { name: 'club-page', params: { id: clubId }, query: { date, start: String(start), duration: String(duration) } };
  }
  if (item.match) return { name: 'booking', params: { id: item.match.id } };
  // A deleted player has no page.
  return item.actor?.name ? { name: 'player', params: { id: item.actor.id } } : { name: 'friends' };
}
</script>

<template>
  <LoadState v-if="!notifications" :failed="failed" class="px-3" @retry="load"><ListSkeleton :rows="4" /></LoadState>
  <p v-else-if="notifications.length === 0" class="px-4 py-6 text-muted">{{ $t('notifications.empty') }}</p>
  <ul v-else class="m-0 list-none p-0">
    <li v-for="item in notifications" :key="item.id">
      <RouterLink :to="target(item)" class="item" :class="{ fresh: fresh.has(item.id) }" @click="$emit('navigate')">
        <strong class="block">{{ text(item) }}</strong>
        <span class="block text-sm text-muted">
          <template v-if="item.match">{{ item.match.clubName }}, {{ day(item.match.date) }}, {{ formatTime(item.match.start) }} · </template>
          <template v-else-if="item.waitlist">{{ day(item.waitlist.date) }}, {{ formatTime(item.waitlist.start) }} · </template>{{ ago(item.createdAt) }}
        </span>
      </RouterLink>
    </li>
  </ul>
</template>

<style scoped>
.item {
  display: block;
  padding: 14px 16px;
  border-bottom: 1px solid var(--color-line);
  color: inherit;
  text-decoration: none;
}
li:last-child .item {
  border-bottom: 0;
}
.item:hover {
  background: #e7efea;
}
/* Unread until now: a tint and a mark at the start of the row. */
.fresh {
  background: #eef6f0;
  box-shadow: inset 4px 0 0 var(--color-turf);
}
.item:focus-visible {
  outline: 3px solid var(--color-turf);
  outline-offset: -3px;
}
</style>
