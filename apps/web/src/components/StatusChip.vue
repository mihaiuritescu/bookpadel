<script setup lang="ts">
import type { ClubStatus } from '@bookpadel/shared';

defineProps<{ status: ClubStatus }>();
</script>

<template>
  <span class="chip" :class="status">{{ $t(`clubStatus.${status}`) }}</span>
</template>

<style scoped>
.chip {
  display: inline-block;
  padding: 3px 10px;
  border-radius: var(--radius-pill);
  background: var(--c-surface-strong);
  color: var(--c-text);
  font-size: 0.875rem;
  font-weight: 650;
  white-space: nowrap;
}
.pending {
  background: var(--c-ball);
  color: var(--c-on-ball);
}
.approved {
  background: var(--c-brand);
  color: var(--c-on-brand);
}
.rejected,
.suspended {
  background: var(--c-danger-bg);
  color: var(--c-on-danger-bg);
}
</style>
