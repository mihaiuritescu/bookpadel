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
  border-radius: 99px;
  background: #e0e9e4;
  color: var(--color-ink);
  font-size: 0.875rem;
  font-weight: 650;
  white-space: nowrap;
}
.pending {
  background: var(--color-ball);
  color: var(--color-court-deep);
}
.approved {
  background: var(--color-court);
  color: #fff;
}
.rejected,
.suspended {
  background: #f9dedc;
  color: #7d1812;
}
</style>
