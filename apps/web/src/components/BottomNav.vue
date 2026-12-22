<script setup lang="ts">
import { mdiAccountMultipleOutline, mdiCalendarOutline, mdiMagnify, mdiMessageOutline, mdiTennisBall } from '@mdi/js';
import { useLiveStore } from '@/stores/live.ts';

// The main places for players on phones, within reach of a thumb.
const live = useLiveStore();
const items = [
  { name: 'clubs', label: 'clubs', icon: mdiMagnify },
  { name: 'matches', label: 'matches', icon: mdiTennisBall },
  { name: 'bookings', label: 'bookingsShort', icon: mdiCalendarOutline },
  { name: 'messages', label: 'messages', icon: mdiMessageOutline },
  { name: 'friends', label: 'friends', icon: mdiAccountMultipleOutline },
] as const;
</script>

<template>
  <nav class="bottom" :aria-label="$t('nav.main')">
    <RouterLink v-for="item in items" :key="item.name" :to="{ name: item.name }">
      <span class="relative">
        <v-icon :icon="item.icon" size="24" />
        <span v-if="item.name === 'messages' && live.counts.messages > 0" class="badge">{{ live.counts.messages }}</span>
      </span>
      {{ $t(`nav.${item.label}`) }}
    </RouterLink>
  </nav>
</template>

<style scoped>
.bottom {
  position: fixed;
  inset: auto 0 0;
  z-index: 5;
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  padding-bottom: env(safe-area-inset-bottom, 0px);
  border-top: 1px solid var(--c-line);
  background: var(--c-surface);
}
a {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  height: 60px;
  color: var(--c-text-muted);
  font-size: 0.75rem;
  font-weight: 600;
  text-decoration: none;
}
a.router-link-active {
  color: var(--c-accent);
}
a:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: -3px;
}
</style>
