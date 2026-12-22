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
/* A glass pill floating above the page, so the content shows through at its edges. */
.bottom {
  position: fixed;
  inset: auto 12px calc(12px + env(safe-area-inset-bottom, 0px));
  z-index: var(--z-nav);
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 2px;
  padding: 6px;
  border: 1px solid var(--c-glass-border);
  border-radius: var(--radius-pill);
  background: var(--c-glass-bg);
  box-shadow: inset 0 1px 0 var(--c-glass-highlight), var(--shadow-2);
  -webkit-backdrop-filter: blur(var(--layout-glass-blur)) saturate(1.6);
  backdrop-filter: blur(var(--layout-glass-blur)) saturate(1.6);
}
a {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  height: calc(var(--layout-tab-bar-height) - 12px);
  border-radius: var(--radius-pill);
  color: var(--c-text-muted);
  font-size: 0.6875rem;
  font-weight: 650;
  text-decoration: none;
}
a.router-link-active {
  background: var(--c-brand);
  color: var(--c-on-brand);
}
a:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: 2px;
}
</style>
