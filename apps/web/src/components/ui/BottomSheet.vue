<script setup lang="ts">
import { mdiClose } from '@mdi/js';
import GlassSurface from './GlassSurface.vue';

// A sheet rising from the bottom on phones, a panel at the side on larger screens.
// Vuetify's dialog keeps the focus inside and closes on Escape.
defineProps<{ title: string }>();
const open = defineModel<boolean>({ required: true });
</script>

<template>
  <v-dialog v-model="open" content-class="sheet-wrap" transition="sheet-up" scrim="var(--c-scrim)" :scrollable="true">
    <GlassSurface class="sheet" role="dialog" aria-modal="true" :aria-label="title">
      <span class="grip" aria-hidden="true" />
      <div class="head">
        <h2>{{ title }}</h2>
        <v-btn :icon="mdiClose" variant="text" :aria-label="$t('common.close')" @click="open = false" />
      </div>
      <div class="body"><slot /></div>
      <footer v-if="$slots.actions" class="actions"><slot name="actions" /></footer>
    </GlassSurface>
  </v-dialog>
</template>

<style>
.sheet-wrap {
  position: fixed !important;
  inset: auto 0 0 0 !important;
  width: 100% !important;
  max-width: none !important;
  margin: 0 !important;
}
@media (min-width: 1024px) {
  .sheet-wrap {
    inset: 0 0 0 auto !important;
    width: 440px !important;
  }
}
/* Movement only, no fading: see the menus. It rises from the bottom, or slides in from the right where it is a side panel. */
.sheet-up-enter-active,
.sheet-up-leave-active {
  transition: transform var(--motion-slow) var(--motion-ease);
}
.sheet-up-enter-from,
.sheet-up-leave-to {
  transform: translateY(100%);
}
@media (min-width: 1024px) {
  .sheet-up-enter-from,
  .sheet-up-leave-to {
    transform: translateX(100%);
  }
}
@media (prefers-reduced-motion: reduce) {
  .sheet-up-enter-active,
  .sheet-up-leave-active {
    transition: none;
  }
}
</style>

<style scoped>
.sheet {
  display: flex;
  flex-direction: column;
  max-height: 88dvh;
  padding: 8px 20px calc(20px + env(safe-area-inset-bottom, 0px));
  border-radius: var(--radius-xl) var(--radius-xl) 0 0;
  background: linear-gradient(135deg, var(--c-glass-sheen), transparent 55%), color-mix(in srgb, var(--c-overlay) 90%, transparent);
  color: var(--c-text);
}
.grip {
  align-self: center;
  width: 40px;
  height: 4px;
  margin-block: 4px 8px;
  border-radius: var(--radius-pill);
  background: var(--c-line-strong);
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.body {
  min-height: 0;
  overflow-y: auto;
  padding-block: 12px;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  padding-top: 12px;
}
@media (min-width: 1024px) {
  .sheet {
    height: 100dvh;
    max-height: none;
    padding-top: 20px;
    border-radius: var(--radius-xl) 0 0 var(--radius-xl);
  }
  .grip {
    display: none;
  }
}
</style>
