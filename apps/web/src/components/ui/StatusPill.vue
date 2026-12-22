<script setup lang="ts">
withDefaults(defineProps<{ tone?: 'neutral' | 'brand' | 'ball' | 'danger' }>(), { tone: 'neutral' });
</script>

<template>
  <span class="pill" :class="tone"><slot /></span>
</template>

<style scoped>
.pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 12px;
  border-radius: var(--radius-pill);
  background: var(--c-surface-strong);
  color: var(--c-text);
  font-size: 0.875rem;
  font-weight: 650;
  white-space: nowrap;
}
.brand {
  background: var(--c-brand);
  color: var(--c-on-brand);
}
.ball {
  background: var(--c-ball);
  color: var(--c-on-ball);
}
.danger {
  background: var(--c-danger-bg);
  color: var(--c-on-danger-bg);
}
</style>
