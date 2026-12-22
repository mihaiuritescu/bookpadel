<script setup lang="ts">
import { type EffectScope, onScopeDispose, watch } from 'vue';
import BottomSheet from '@/components/ui/BottomSheet.vue';
import { usePhone } from '@/composables/usePhone.ts';

/**
 * Every menu in the header opens the same way: a frosted panel that pops out of its button on larger
 * screens, a sheet that rises from the bottom on phones. What is inside is up to the menu.
 */
withDefaults(defineProps<{ title: string; width?: number }>(), { width: 320 });
const open = defineModel<boolean>({ default: false });
const isPhone = usePhone();

/**
 * Keeps the menu on its button while the page scrolls. Vuetify's own "reposition" waits two animation frames,
 * so the menu trails the page and then jumps into place; a scroll event comes before the frame is painted.
 */
const followScroll = (data: { isActive: { value: boolean }; updateLocation: { value?: ((event: Event) => void) | undefined } }, _props: unknown, scope: EffectScope) => {
  const move = (event: Event) => data.updateLocation.value?.(event);
  scope.run(() => {
    watch(
      () => data.isActive.value,
      (active) => {
        if (active) window.addEventListener('scroll', move, { passive: true });
        else window.removeEventListener('scroll', move);
      },
      { immediate: true },
    );
    onScopeDispose(() => window.removeEventListener('scroll', move));
  });
};

/** What the button needs to open the menu on a phone; on larger screens Vuetify gives its own. */
const phoneProps = (isOpen: boolean, toggle: () => void) => ({
  onClick: toggle,
  'aria-haspopup': 'dialog' as const,
  'aria-expanded': isOpen,
});
</script>

<template>
  <template v-if="isPhone">
    <slot name="activator" :props="phoneProps(open, () => (open = !open))" />
    <BottomSheet v-model="open" :title="title"><slot /></BottomSheet>
  </template>
  <v-menu v-else v-model="open" location="bottom end" offset="10" transition="menu-pop" :scroll-strategy="followScroll" content-class="menu-wrap">
    <template #activator="{ props }">
      <slot name="activator" :props="{ ...props, 'aria-haspopup': 'dialog' as const }" />
    </template>
    <div class="menu-panel" role="dialog" :aria-label="title" :style="{ width: `min(${width}px, calc(100vw - 24px))` }">
      <slot />
    </div>
  </v-menu>
</template>

<style>
/* A menu is outside the component that opens it, so these cannot be scoped. */
.menu-panel {
  max-height: min(600px, calc(100dvh - 96px));
  overflow-x: hidden;
  overflow-y: auto;
  border: 1px solid var(--c-glass-border);
  border-radius: var(--radius-lg);
  background: linear-gradient(135deg, var(--c-glass-sheen), transparent 55%), color-mix(in srgb, var(--c-overlay) 90%, transparent);
  box-shadow: inset 0 1px 0 var(--c-glass-highlight), var(--shadow-2);
  -webkit-backdrop-filter: blur(var(--layout-glass-blur)) saturate(1.9) brightness(1.04);
  backdrop-filter: blur(var(--layout-glass-blur)) saturate(1.9) brightness(1.04);
  color: var(--c-text);
}
.menu-panel::-webkit-scrollbar-track {
  /* Keeps the scroll bar clear of the rounded corners. */
  margin-block: var(--radius-lg);
}
.menu-wrap {
  transform-origin: top right;
}
/* Only movement, never opacity: a faded parent leaves the glass inside with nothing to blur until it is done. */
.menu-pop-enter-active,
.menu-pop-leave-active {
  transition: transform var(--motion-base) var(--motion-ease);
}
.menu-pop-enter-from,
.menu-pop-leave-to {
  transform: translateY(-8px) scale(0.95);
}
@media (prefers-reduced-motion: reduce) {
  .menu-pop-enter-active,
  .menu-pop-leave-active {
    transition: none;
  }
}
</style>
