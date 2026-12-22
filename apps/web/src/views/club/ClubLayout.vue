<script setup lang="ts">
import type { ClubProfileInput } from '@bookpadel/shared';
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { clubApi } from '@/api/clubs.ts';
import ClubProfileForm from '@/components/club/ClubProfileForm.vue';
import ListSkeleton from '@/components/ListSkeleton.vue';
import LoadState from '@/components/LoadState.vue';
import Skel from '@/components/Skel.vue';
import StatusChip from '@/components/StatusChip.vue';
import { useClubStore } from '@/stores/club.ts';
import { useToastStore } from '@/stores/toast.ts';

const store = useClubStore();
const toast = useToastStore();
const router = useRouter();
const route = useRoute();
/** On phones not every tab fits: the current one is scrolled into view. */
const nav = ref<HTMLElement>();
// One pill slides under the tabs, placed from the active tab's own box. The first placement does not slide in.
const thumb = ref({ x: 0, width: 0 });
const isReady = ref(false);
function place() {
  const active = nav.value?.querySelector<HTMLElement>('.router-link-exact-active');
  if (active) thumb.value = { x: active.offsetLeft, width: active.offsetWidth };
}
watch(
  [() => route.name, nav],
  async () => {
    await nextTick();
    place();
    // Only when the tab is cut off at an edge; moving the strip for every change would pull it against the pill.
    const active = nav.value?.querySelector<HTMLElement>('.router-link-exact-active');
    const strip = nav.value;
    if (active && strip) {
      const margin = 16;
      const left = active.offsetLeft - margin;
      const right = active.offsetLeft + active.offsetWidth + margin - strip.clientWidth;
      const target = left < strip.scrollLeft ? left : right > strip.scrollLeft ? right : null;
      if (target !== null) strip.scrollTo({ left: Math.max(0, target), behavior: isReady.value ? 'smooth' : 'instant' });
    }
    requestAnimationFrame(() => (isReady.value = true));
  },
  { immediate: true },
);
let observer: ResizeObserver | undefined;
watch(nav, (element) => {
  observer?.disconnect();
  if (!element) return;
  observer = new ResizeObserver(place);
  observer.observe(element);
  void document.fonts?.ready.then(place);
});
onBeforeUnmount(() => observer?.disconnect());
const { t } = useI18n();
const failed = ref(false);

const tabs = [
  { name: 'club', label: 'overview' },
  { name: 'club-calendar', label: 'calendar' },
  { name: 'club-details', label: 'details' },
  { name: 'club-courts', label: 'courts' },
  { name: 'club-schedule', label: 'schedule' },
  { name: 'club-prices', label: 'prices' },
  { name: 'club-payments', label: 'payments' },
  { name: 'club-invoicing', label: 'invoicing' },
] as const;

async function load() {
  failed.value = false;
  try {
    await store.load();
  } catch {
    failed.value = true;
  }
}
onMounted(load);

async function create(input: ClubProfileInput) {
  await store.apply(clubApi.create(input));
  toast.show(t('club.create.done'));
  await router.push({ name: 'club' });
}
</script>

<template>
  <div class="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
    <LoadState v-if="store.club === undefined" :failed="failed" @retry="load">
      <h1><Skel width="min(11em, 90%)" /></h1>
      <div class="tabs">
        <span v-for="tab in tabs" :key="tab.name">{{ $t(`club.tabs.${tab.label}`) }}</span>
      </div>
      <ListSkeleton :rows="5" />
    </LoadState>
    <template v-else-if="store.club === null">
      <h1>{{ $t('club.create.title') }}</h1>
      <p class="mt-3 mb-7 max-w-prose text-muted">{{ $t('club.create.lead') }}</p>
      <ClubProfileForm :club="null" :submit-label="$t('club.create.submit')" :save="create" />
    </template>
    <template v-else>
      <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 class="min-w-0 wrap-anywhere">{{ store.club.name }}</h1>
        <StatusChip :status="store.club.status" />
      </div>
      <nav ref="nav" class="tabs" :aria-label="$t('titles.club')">
        <span class="thumb" :class="{ animated: isReady }" :style="{ width: `${thumb.width}px`, transform: `translateX(${thumb.x}px)` }" aria-hidden="true" />
        <RouterLink v-for="tab in tabs" :key="tab.name" :to="{ name: tab.name }">
          {{ $t(`club.tabs.${tab.label}`) }}
        </RouterLink>
      </nav>
      <RouterView :club="store.club" />
    </template>
  </div>
</template>

<style scoped>
/* A pill bar that scrolls sideways when the tabs do not fit. */
.tabs {
  position: relative;
  display: flex;
  gap: 4px;
  margin: 20px 0 20px;
  padding: 4px;
  overflow-x: auto;
  border-radius: var(--radius-pill);
  background: var(--c-surface);
  scrollbar-width: none;
}
.thumb {
  position: absolute;
  top: 4px;
  bottom: 4px;
  left: 0;
  border-radius: var(--radius-pill);
  background: var(--c-brand);
  pointer-events: none;
}
.thumb.animated {
  transition:
    transform var(--motion-base) var(--motion-ease),
    width var(--motion-base) var(--motion-ease);
}
.tabs > a {
  position: relative;
}
.tabs > * {
  flex: none;
  padding: 10px 18px;
  border-radius: var(--radius-pill);
  color: var(--c-text-muted);
  font-weight: 650;
  text-decoration: none;
  white-space: nowrap;
  transition: color var(--motion-base) var(--motion-ease);
}
.tabs a:not(.router-link-exact-active):hover {
  background: var(--c-surface-variant);
  color: var(--c-text);
}
.tabs a.router-link-exact-active {
  color: var(--c-on-brand);
}
@media (prefers-reduced-motion: reduce) {
  .thumb.animated,
  .tabs > * {
    transition: none;
  }
}
.tabs a:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: -3px;
}
</style>
