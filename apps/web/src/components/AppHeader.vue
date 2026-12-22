<script setup lang="ts">
import {
  mdiAccountMultipleOutline,
  mdiCalendarOutline,
  mdiFlagOutline,
  mdiMagnify,
  mdiMessageOutline,
  mdiShieldAccountOutline,
  mdiTennisBall,
} from '@mdi/js';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useLiveStore } from '@/stores/live.ts';
import { useSessionStore } from '@/stores/session.ts';
import AccountMenu from './AccountMenu.vue';
import BrandLogo from './BrandLogo.vue';
import GlassSurface from './ui/GlassSurface.vue';
import LanguageSwitch from './LanguageSwitch.vue';
import ThemeSwitch from './ThemeSwitch.vue';
import NotificationBell from './NotificationBell.vue';

const session = useSessionStore();
const live = useLiveStore();
const { t } = useI18n();

const isPlayer = computed(() => session.user?.role === 'player');
const links = computed(() => {
  const search = { name: 'clubs', label: 'clubs', icon: mdiMagnify } as const;
  switch (session.user?.role) {
    case 'player':
      return [
        search,
        { name: 'matches', label: 'matches', icon: mdiTennisBall } as const,
        { name: 'bookings', label: 'bookings', icon: mdiCalendarOutline } as const,
        { name: 'friends', label: 'friends', icon: mdiAccountMultipleOutline } as const,
      ];
    case 'club':
      return [{ name: 'club-calendar', label: 'calendar', icon: mdiCalendarOutline } as const];
    case 'admin':
      return [
        { name: 'admin-clubs', label: 'clubs', icon: mdiMagnify } as const,
        { name: 'admin-reports', label: 'reports', icon: mdiFlagOutline } as const,
        { name: 'admin-data-requests', label: 'dataRequests', icon: mdiShieldAccountOutline } as const,
      ];
    default:
      return [search];
  }
});
const messagesLabel = computed(() =>
  live.counts.messages > 0 ? t('nav.unread', { label: t('nav.messages'), n: live.counts.messages }) : t('nav.messages'),
);
</script>

<template>
  <header class="top">
    <GlassSurface class="bar mx-auto flex max-w-6xl items-center gap-2 px-3 sm:gap-4 sm:px-5">
      <RouterLink :to="{ name: session.isLoggedIn ? 'home' : 'landing' }" class="link flex items-center no-underline! mr-auto">
        <BrandLogo />
      </RouterLink>
      <!-- Only once we know who this is, so it does not show "Log in" to people who are logged in. -->
      <template v-if="session.ready">
        <nav class="hidden items-center gap-6 lg:flex" :aria-label="$t('nav.main')">
          <RouterLink v-for="item in links" :key="item.name" :to="{ name: item.name }" class="nav-link">
            {{ $t(`nav.${item.label}`) }}
          </RouterLink>
        </nav>
        <!-- Visitors choose the language and the look here; once logged in they are in the account menu. -->
        <template v-if="!session.user">
          <LanguageSwitch />
          <ThemeSwitch />
        </template>
        <template v-if="isPlayer">
          <!-- On phones messages are in the bar at the bottom. -->
          <RouterLink :to="{ name: 'messages' }" class="icon hidden! lg:inline-flex!" :aria-label="messagesLabel">
            <span class="relative">
              <v-icon :icon="mdiMessageOutline" size="26" />
              <span v-if="live.counts.messages > 0" class="badge">{{ live.counts.messages > 99 ? '99+' : live.counts.messages }}</span>
            </span>
          </RouterLink>
          <NotificationBell />
        </template>
        <AccountMenu v-if="session.user" :links="links" />
        <template v-else>
          <v-btn :to="{ name: 'login' }" variant="text" color="primary" class="px-2!">{{ $t('nav.login') }}</v-btn>
          <v-btn :to="{ name: 'register' }" color="primary" class="hidden! sm:inline-grid!">{{ $t('nav.register') }}</v-btn>
        </template>
      </template>
    </GlassSurface>
  </header>
</template>

<style scoped>
/* A glass bar floating over the page, which scrolls under it. */
.top {
  position: sticky;
  top: 0;
  z-index: var(--z-nav);
  padding: 10px 12px 0;
}
.bar {
  height: var(--layout-top-bar-height);
  border-radius: var(--radius-pill);
}
.nav-link {
  padding: 10px 16px;
  border-radius: var(--radius-pill);
  color: var(--c-text);
  font-weight: 600;
  text-decoration: none;
}
.nav-link:hover {
  background: var(--c-surface-variant);
}
.nav-link.router-link-active {
  background: var(--c-brand);
  color: var(--c-on-brand);
}
.nav-link:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: 3px;
}
.icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: var(--radius-sm);
  color: var(--c-text);
}
.icon:hover,
.icon.router-link-active {
  color: var(--c-accent);
}
.icon:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: -2px;
}
</style>
