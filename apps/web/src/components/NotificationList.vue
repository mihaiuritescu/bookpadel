<script setup lang="ts">
import { ref, watch } from 'vue';
import { inboxApi } from '@/api/social.ts';
import ListSkeleton from '@/components/ListSkeleton.vue';
import LoadState from '@/components/LoadState.vue';
import { useFormat } from '@/composables/useFormat.ts';
import { useNotificationInfo } from '@/composables/useNotificationInfo.ts';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';
import { useLive } from '@/composables/useLive.ts';
import { useLiveStore } from '@/stores/live.ts';

/** Shown only while the bell's dropdown or panel is open, so opening it is reading it. */
defineEmits<{ navigate: [] }>();
const { ago } = useFormat();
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

const { text, detail, target } = useNotificationInfo();
</script>

<template>
  <LoadState v-if="!notifications" :failed="failed" class="px-3" @retry="load"><ListSkeleton :rows="4" /></LoadState>
  <p v-else-if="notifications.length === 0" class="px-4 py-6 text-muted">{{ $t('notifications.empty') }}</p>
  <ul v-else class="m-0 list-none p-0">
    <li v-for="item in notifications" :key="item.id">
      <RouterLink :to="target(item)" class="item" :class="{ fresh: fresh.has(item.id) }" @click="$emit('navigate')">
        <strong class="block">{{ text(item) }}</strong>
        <span class="block text-sm text-muted">
          <template v-if="detail(item)">{{ detail(item) }} · </template>{{ ago(item.createdAt) }}
        </span>
      </RouterLink>
    </li>
  </ul>
</template>

<style scoped>
ul {
  padding: 6px !important;
}
.item {
  position: relative;
  display: block;
  padding: 12px 16px 12px 28px;
  border-radius: var(--radius-md);
  color: inherit;
  text-decoration: none;
}
.item:hover {
  background: var(--c-surface-variant);
}
/* Unread until now: a tint and a dot at the start of the row. */
.fresh {
  background: var(--c-surface-variant);
}
.fresh::before {
  content: '';
  position: absolute;
  top: 50%;
  left: 11px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--c-accent);
  transform: translateY(-50%);
}
.item:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: -3px;
}
</style>
