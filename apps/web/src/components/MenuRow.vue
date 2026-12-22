<script setup lang="ts">
// One line of a menu: a link or a button, with an icon, the same everywhere.
defineProps<{ icon: string; to?: object; active?: boolean }>();
</script>

<template>
  <component :is="to ? 'RouterLink' : 'button'" :to="to" :type="to ? undefined : 'button'" class="row" :class="{ active }">
    <v-icon :icon="icon" size="22" />
    <span><slot /></span>
  </component>
</template>

<style scoped>
.row {
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
  min-height: 48px;
  padding: 0 14px;
  border-radius: var(--radius-md);
  color: var(--c-text);
  font-weight: 600;
  text-align: start;
  text-decoration: none;
  cursor: pointer;
  transition: background var(--motion-fast) var(--motion-ease), transform var(--motion-fast) var(--motion-ease);
}
.row:hover {
  background: var(--c-surface-variant);
}
.row:active {
  transform: scale(0.98);
}
.row.router-link-active,
.row.active {
  color: var(--c-accent);
}
.row:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: -3px;
}
</style>
