<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router';

// A bookable hour: the time, and the price under it. Taken ones stay visible but cannot be chosen.
// With `to` it is a link to the page where the hour is booked, otherwise a button that can be chosen.
defineProps<{ time: string; price?: string; selected?: boolean; taken?: boolean; to?: RouteLocationRaw }>();
</script>

<template>
  <RouterLink v-if="to" :to="to" class="slot">
    <span class="time">{{ time }}</span>
    <span v-if="price" class="price">{{ price }}</span>
  </RouterLink>
  <button v-else type="button" class="slot" :class="{ selected, taken }" :aria-pressed="selected" :disabled="taken">
    <span class="time">{{ time }}</span>
    <span v-if="price" class="price">{{ price }}</span>
  </button>
</template>

<style scoped>
.slot {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 76px;
  min-height: 56px;
  padding: 8px 14px;
  border-radius: var(--radius-md);
  background: var(--c-surface-variant);
  color: var(--c-text);
  font: inherit;
  color: var(--c-text);
  text-decoration: none;
  cursor: pointer;
  transition: background var(--motion-fast) var(--motion-ease), transform var(--motion-fast) var(--motion-ease);
}
.slot:hover:not(:disabled) {
  background: var(--c-surface-strong);
}
.time {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.price {
  color: var(--c-text-muted);
  font-size: 0.8125rem;
}
.selected,
.selected:hover:not(:disabled) {
  background: var(--c-brand);
  color: var(--c-on-brand);
}
.selected .price {
  color: inherit;
}
.taken {
  background: transparent;
  color: var(--c-text-muted);
  cursor: not-allowed;
  box-shadow: inset 0 0 0 1px var(--c-line);
}
.taken .time {
  text-decoration: line-through;
}
.slot:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: 2px;
}

@media (prefers-reduced-motion: no-preference) {
  .slot:active {
    transform: scale(0.95);
  }
}
</style>
