<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import AppHeader from '@/components/AppHeader.vue';
import BottomNav from '@/components/BottomNav.vue';
import LiveAlerts from '@/components/LiveAlerts.vue';
import PageBackdrop from '@/components/PageBackdrop.vue';
import NavigationProgress from '@/components/NavigationProgress.vue';
import { useTitleBadge } from '@/composables/useTitleBadge.ts';
import { useSessionStore } from '@/stores/session.ts';
import { useThemeStore } from '@/stores/theme.ts';
import { useToastStore } from '@/stores/toast.ts';

const toast = useToastStore();
useThemeStore();
const session = useSessionStore();
const route = useRoute();
useTitleBadge();
const hasBottomNav = computed(() => session.user?.role === 'player' && !route.meta.isChat);
</script>

<template>
  <v-app>
    <PageBackdrop />
    <a href="#content" class="skip link">{{ $t('nav.skip') }}</a>
    <NavigationProgress />
    <AppHeader />
    <main id="content" tabindex="-1" class="relative flex grow flex-col outline-none" :class="{ 'with-bottom-nav': hasBottomNav }">
      <RouterView v-slot="{ Component }">
        <Transition name="page" mode="out-in"><component :is="Component" /></Transition>
      </RouterView>
    </main>
    <BottomNav v-if="hasBottomNav" class="lg:hidden!" />
    <LiveAlerts />
    <v-snackbar v-model="toast.visible" location="top" :color="toast.kind === 'error' ? 'error' : 'primary'" :timeout="5000">
      <span role="status">{{ toast.text }}</span>
    </v-snackbar>
  </v-app>
</template>

<style scoped>
@media (max-width: 1023px) {
  .with-bottom-nav {
    padding-bottom: calc(var(--layout-tab-bar-height) + 24px + env(safe-area-inset-bottom, 0px));
  }
}
.skip {
  position: absolute;
  left: 16px;
  top: -60px;
  z-index: 10;
  padding: 8px 12px;
  background: var(--c-surface);
}
.skip:focus {
  top: 12px;
}
</style>
