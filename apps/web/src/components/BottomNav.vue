<script setup lang="ts">
import { mdiAccountMultipleOutline, mdiCalendarOutline, mdiMagnify, mdiMessageOutline, mdiTennisBall } from '@mdi/js';
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useLiveStore } from '@/stores/live.ts';

// The main places for players on phones, within reach of a thumb.
const live = useLiveStore();
const route = useRoute();

// One pill slides to the tab that is open, like the choices in a segmented control.
const nav = ref<HTMLElement>();
const thumb = ref({ x: 0, width: 0, shown: false });
const isReady = ref(false);
function place() {
  const active = nav.value?.querySelector<HTMLElement>('a.router-link-active');
  thumb.value = active ? { x: active.offsetLeft, width: active.offsetWidth, shown: true } : { ...thumb.value, shown: false };
}
let observer: ResizeObserver | undefined;
onMounted(async () => {
  await nextTick();
  place();
  requestAnimationFrame(() => (isReady.value = true));
  observer = new ResizeObserver(place);
  if (nav.value) observer.observe(nav.value);
});
onBeforeUnmount(() => observer?.disconnect());
watch(() => route.fullPath, () => void nextTick(place), { flush: 'post' });
const items = [
  { name: 'clubs', label: 'clubs', icon: mdiMagnify },
  { name: 'matches', label: 'matches', icon: mdiTennisBall },
  { name: 'bookings', label: 'bookingsShort', icon: mdiCalendarOutline },
  { name: 'messages', label: 'messages', icon: mdiMessageOutline },
  { name: 'friends', label: 'friends', icon: mdiAccountMultipleOutline },
] as const;
</script>

<template>
  <nav ref="nav" class="bottom" :aria-label="$t('nav.main')">
    <span
      class="thumb"
      :class="{ animated: isReady, shown: thumb.shown }"
      :style="{ width: `${thumb.width}px`, transform: `translateX(${thumb.x}px)` }"
      aria-hidden="true"
    />
    <RouterLink v-for="item in items" :key="item.name" :to="{ name: item.name }">
      <span class="relative">
        <v-icon :icon="item.icon" size="24" />
        <span v-if="item.name === 'messages' && live.counts.messages > 0" class="badge">{{ live.counts.messages }}</span>
      </span>
      {{ $t(`nav.${item.label}`) }}
    </RouterLink>
  </nav>
</template>

<style scoped>
/* A glass pill floating above the page, so the content shows through at its edges. */
.bottom {
  position: fixed;
  inset: auto 12px calc(12px + env(safe-area-inset-bottom, 0px));
  z-index: var(--z-nav);
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 2px;
  padding: 6px;
  border: 1px solid var(--c-glass-border);
  border-radius: var(--radius-pill);
  background: linear-gradient(135deg, var(--c-glass-sheen), transparent 55%), var(--c-glass-bg);
  box-shadow: inset 0 1px 0 var(--c-glass-highlight), inset 0 0 0 1px var(--c-glass-sheen), var(--shadow-2);
  -webkit-backdrop-filter: blur(var(--layout-glass-blur)) saturate(1.9) brightness(1.04);
  backdrop-filter: blur(var(--layout-glass-blur)) saturate(1.9) brightness(1.04);
}
.thumb {
  position: absolute;
  top: 6px;
  bottom: 6px;
  left: 0;
  border-radius: var(--radius-pill);
  background: var(--c-brand);
  opacity: 0;
  pointer-events: none;
}
.thumb.shown {
  opacity: 1;
}
.thumb.animated {
  transition:
    transform var(--motion-slow) var(--motion-ease),
    width var(--motion-slow) var(--motion-ease),
    opacity var(--motion-base) var(--motion-ease);
}
a {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  height: calc(var(--layout-tab-bar-height) - 12px);
  border-radius: var(--radius-pill);
  color: var(--c-text-muted);
  font-size: 0.6875rem;
  font-weight: 650;
  text-decoration: none;
}
a {
  transition: color var(--motion-base) var(--motion-ease);
}
a.router-link-active {
  color: var(--c-on-brand);
}
@media (prefers-reduced-motion: reduce) {
  .thumb.animated,
  a {
    transition: none;
  }
}
a:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: 2px;
}
</style>
