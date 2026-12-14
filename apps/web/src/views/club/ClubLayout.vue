<script setup lang="ts">
import type { ClubProfileInput } from '@bookpadel/shared';
import { nextTick, onMounted, ref, watch } from 'vue';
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
watch(
  [() => route.name, nav],
  async () => {
    await nextTick();
    const active = nav.value?.querySelector<HTMLElement>('.router-link-exact-active');
    if (active && nav.value) nav.value.scrollLeft = active.offsetLeft - nav.value.offsetLeft - 16;
  },
  { immediate: true },
);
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
        <RouterLink v-for="tab in tabs" :key="tab.name" :to="{ name: tab.name }">
          {{ $t(`club.tabs.${tab.label}`) }}
        </RouterLink>
      </nav>
      <RouterView :club="store.club" />
    </template>
  </div>
</template>

<style scoped>
.tabs {
  display: flex;
  gap: 24px;
  /* Runs to the edge of the screen, so a cut-off tab reads as "scroll for more". */
  margin: 20px -16px 32px;
  padding-inline: 16px;
  overflow-x: auto;
  scrollbar-width: none;
  border-bottom: 1px solid var(--color-line);
}
@media (min-width: 640px) {
  .tabs {
    margin-inline: -24px;
    padding-inline: 24px;
  }
}
.tabs > * {
  padding: 12px 0 10px;
  border-bottom: 4px solid transparent;
  color: var(--color-muted);
  font-weight: 600;
  text-decoration: none;
  white-space: nowrap;
}
.tabs a:hover {
  color: var(--color-ink);
}
.tabs a.router-link-exact-active {
  border-color: var(--color-court);
  color: var(--color-court-deep);
}
.tabs a:focus-visible {
  outline: 3px solid var(--color-turf);
  outline-offset: -3px;
}
</style>
