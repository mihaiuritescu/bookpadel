<script setup lang="ts">
import type { CourtType } from '@bookpadel/shared';

// To scale: a doubles court is 20 x 10 m, a singles court 20 x 6 m.
const props = defineProps<{ type: CourtType }>();
const width = props.type === 'double' ? 10 : 6;
</script>

<template>
  <svg viewBox="0 0 20 10" width="64" height="32" aria-hidden="true" class="shrink-0">
    <g :transform="`translate(0 ${(10 - width) / 2})`">
      <rect width="20" :height="width" rx="0.4" fill="var(--c-court-surface)" />
      <path :d="`M3.05 0V${width}M16.95 0V${width}M3.05 ${width / 2}H16.95`" stroke="var(--c-court-line)" stroke-width="0.25" />
      <path :d="`M10 0V${width}`" stroke="var(--c-court-line)" stroke-width="0.5" stroke-dasharray="0.5 0.35" />
    </g>
  </svg>
</template>
