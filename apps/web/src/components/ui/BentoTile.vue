<script setup lang="ts">
// One tile of a bento grid: a borderless, tonal surface with large corners.
withDefaults(defineProps<{ as?: string; tone?: 'default' | 'raised' | 'brand' | 'ball' | 'inverse' }>(), {
  as: 'div',
  tone: 'default',
});
</script>

<template>
  <component :is="as" class="tile" :class="tone"><slot /></component>
</template>

<style scoped>
.tile {
  padding: 20px;
  border-radius: var(--radius-lg);
  background: var(--c-surface);
  color: var(--c-text);
}
/* The global heading colour is for the page; on a tinted tile it must follow the tile. */
.tile :deep(h1),
.tile :deep(h2),
.tile :deep(h3) {
  color: inherit;
}
.raised {
  background: var(--c-surface-variant);
}
.brand {
  background: var(--c-brand);
  color: var(--c-on-brand);
}
.ball {
  background: var(--c-ball);
  color: var(--c-on-ball);
}
.inverse {
  background: var(--c-inverse);
  color: var(--c-on-inverse);
}
</style>
