<script setup lang="ts">
import {
  mdiAccountMultipleOutline,
  mdiAccountOutline,
  mdiCalendarOutline,
  mdiClose,
  mdiFlagOutline,
  mdiHomeOutline,
  mdiLogout,
  mdiMagnify,
  mdiMessageOutline,
  mdiShieldAccountOutline,
  mdiTennisBall,
} from '@mdi/js';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { useErrorText } from '@/composables/useErrorText.ts';
import { usePhone } from '@/composables/usePhone.ts';
import { useLiveStore } from '@/stores/live.ts';
import { useSessionStore } from '@/stores/session.ts';
import { useToastStore } from '@/stores/toast.ts';
import BrandLogo from './BrandLogo.vue';
import GlassSurface from './ui/GlassSurface.vue';
import LanguageSwitch from './LanguageSwitch.vue';
import ThemeSwitch from './ThemeSwitch.vue';
import NotificationBell from './NotificationBell.vue';
import UserAvatar from './UserAvatar.vue';

const session = useSessionStore();
const live = useLiveStore();
const toast = useToastStore();
const router = useRouter();
const route = useRoute();
const { t } = useI18n();
const { errorText } = useErrorText();
/** On phones the avatar opens a sidebar instead of a dropdown. */
const isPhone = usePhone();
const sidebar = ref(false);
const sidebarClose = ref<{ $el: HTMLElement }>();
watch(() => route.fullPath, () => (sidebar.value = false));
// Escape closes it wherever the focus is, and opening it moves the focus inside.
function closeOnEscape(event: KeyboardEvent) {
  if (event.key === 'Escape') sidebar.value = false;
}
watch(sidebar, async (open) => {
  if (!open) return document.removeEventListener('keydown', closeOnEscape);
  document.addEventListener('keydown', closeOnEscape);
  await nextTick();
  sidebarClose.value?.$el.focus();
});
onBeforeUnmount(() => document.removeEventListener('keydown', closeOnEscape));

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

async function logout() {
  sidebar.value = false;
  try {
    await session.logout();
    await router.push({ name: 'landing' });
  } catch (error) {
    toast.show(errorText(error), 'error');
  }
}
</script>

<template>
  <header class="top">
    <GlassSurface class="bar mx-auto flex max-w-6xl items-center gap-2 px-3 sm:gap-4 sm:px-5">
      <RouterLink :to="{ name: session.isLoggedIn ? 'home' : 'landing' }" class="link no-underline! mr-auto">
        <BrandLogo />
      </RouterLink>
      <!-- Only once we know who this is, so it does not show "Log in" to people who are logged in. -->
      <template v-if="session.ready">
        <nav class="hidden items-center gap-6 lg:flex" :aria-label="$t('nav.main')">
          <RouterLink v-for="item in links" :key="item.name" :to="{ name: item.name }" class="nav-link">
            {{ $t(`nav.${item.label}`) }}
          </RouterLink>
        </nav>
        <!-- Players have more up here, so on phones the languages are in the menu. -->
        <LanguageSwitch :class="{ 'hidden! sm:flex!': isPlayer }" />
        <ThemeSwitch />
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
        <template v-if="session.user && isPhone">
          <button type="button" class="account" :aria-label="$t('nav.accountMenu')" aria-haspopup="dialog" :aria-expanded="sidebar" @click="sidebar = true">
            <UserAvatar :user="session.user" :size="40" />
          </button>
        </template>
        <v-menu v-else-if="session.user">
          <template #activator="{ props }">
            <button v-bind="props" type="button" class="account" :aria-label="$t('nav.accountMenu')">
              <UserAvatar :user="session.user" :size="40" />
            </button>
          </template>
          <v-list min-width="200">
            <v-list-item :to="{ name: 'home' }" :prepend-icon="mdiHomeOutline" :title="$t('nav.home')" />
            <v-list-item v-for="item in links" :key="item.name" :to="{ name: item.name }" :prepend-icon="item.icon" :title="$t(`nav.${item.label}`)" :class="isPlayer ? 'hidden!' : 'lg:hidden!'" />
            <v-list-item :to="{ name: 'profile' }" :prepend-icon="mdiAccountOutline" :title="$t('nav.profile')" />
            <div v-if="isPlayer" class="px-3 sm:hidden"><LanguageSwitch /></div>
            <v-list-item :prepend-icon="mdiLogout" :title="$t('nav.logout')" @click="logout" />
          </v-list>
        </v-menu>
        <template v-else>
          <v-btn :to="{ name: 'login' }" variant="text" color="primary" class="px-2!">{{ $t('nav.login') }}</v-btn>
          <v-btn :to="{ name: 'register' }" color="primary" class="hidden! sm:inline-grid!">{{ $t('nav.register') }}</v-btn>
        </template>
      </template>
    </GlassSurface>
    <!-- Outside the bar: its blur would make it the frame of anything fixed inside it. -->
  <v-navigation-drawer v-if="session.ready && session.user && isPhone" v-model="sidebar" temporary location="right" width="300" :aria-label="$t('nav.accountMenu')">
        <div class="sidebar-head">
          <UserAvatar :user="session.user" :size="48" />
          <p class="min-w-0 grow font-bold wrap-anywhere">{{ session.user.firstName }} {{ session.user.lastName }}</p>
          <v-btn ref="sidebarClose" :icon="mdiClose" variant="text" :aria-label="$t('common.close')" @click="sidebar = false" />
        </div>
        <v-list nav>
          <v-list-item :to="{ name: 'home' }" :prepend-icon="mdiHomeOutline" :title="$t('nav.home')" />
          <v-list-item v-for="item in links" v-show="!isPlayer" :key="item.name" :to="{ name: item.name }" :prepend-icon="item.icon" :title="$t(`nav.${item.label}`)" />
          <v-list-item :to="{ name: 'profile' }" :prepend-icon="mdiAccountOutline" :title="$t('nav.profile')" />
        </v-list>
        <!-- Others have the languages in the header. -->
        <div v-if="isPlayer" class="px-4 py-2"><LanguageSwitch /></div>
        <template #append>
          <v-list nav>
            <v-list-item :prepend-icon="mdiLogout" :title="$t('nav.logout')" @click="logout" />
          </v-list>
        </template>
      </v-navigation-drawer>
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
.account {
  display: flex;
  border-radius: 50%;
  cursor: pointer;
}
.account:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: 2px;
}
.sidebar-head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 8px 16px 16px;
  border-bottom: 1px solid var(--c-line);
}
</style>
