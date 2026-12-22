<script setup lang="ts">
// Frosted glass, only for what floats above other content: bars, sheets, alerts.
withDefaults(defineProps<{ as?: string }>(), { as: 'div' });
</script>

<template>
  <component :is="as" class="glass"><slot /></component>
</template>

<style scoped>
.glass {
  color: var(--c-text);
  border: 1px solid var(--c-glass-border);
  background: linear-gradient(135deg, var(--c-glass-sheen), transparent 55%), var(--c-glass-bg);
  box-shadow: inset 0 1px 0 var(--c-glass-highlight), inset 0 0 0 1px var(--c-glass-sheen), var(--shadow-2);
  -webkit-backdrop-filter: blur(var(--layout-glass-blur)) saturate(1.9) brightness(1.04);
  backdrop-filter: blur(var(--layout-glass-blur)) saturate(1.9) brightness(1.04);
}
/* Without blur support the glass would be unreadable over content, so it becomes solid. */
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .glass {
    background: var(--c-overlay);
  }
}
</style>
