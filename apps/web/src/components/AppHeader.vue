<script setup lang="ts">
import {
  mdiAccountMultipleOutline,
  mdiAccountOutline,
  mdiBellOutline,
  mdiCalendarOutline,
  mdiFlagOutline,
  mdiHomeOutline,
  mdiLogout,
  mdiMagnify,
  mdiMessageOutline,
  mdiTennisBall,
} from '@mdi/js';
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { useErrorText } from '@/composables/useErrorText.ts';
import { useLiveStore } from '@/stores/live.ts';
import { useSessionStore } from '@/stores/session.ts';
import { useToastStore } from '@/stores/toast.ts';
import BrandLogo from './BrandLogo.vue';
import LanguageSwitch from './LanguageSwitch.vue';
import UserAvatar from './UserAvatar.vue';

const session = useSessionStore();
const live = useLiveStore();
const toast = useToastStore();
const router = useRouter();
const { errorText } = useErrorText();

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
      ];
    default:
      return [search];
  }
});
// On phones messages are in the bar at the bottom.
const inbox = computed(
  () =>
    [
      { name: 'messages', icon: mdiMessageOutline, count: live.counts.messages, onPhones: false },
      { name: 'notifications', icon: mdiBellOutline, count: live.counts.notifications, onPhones: true },
    ] as const,
);

async function logout() {
  try {
    await session.logout();
    await router.push({ name: 'landing' });
  } catch (error) {
    toast.show(errorText(error), 'error');
  }
}
</script>

<template>
  <header class="border-0 border-b border-solid border-line bg-white">
    <div class="mx-auto flex h-16 max-w-6xl items-center gap-2 px-4 sm:gap-4 sm:px-6">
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
        <template v-if="isPlayer">
          <RouterLink
            v-for="item in inbox"
            :key="item.name"
            :to="{ name: item.name }"
            class="icon"
            :class="{ 'hidden! lg:inline-flex!': !item.onPhones }"
            :aria-label="item.count > 0 ? $t('nav.unread', { label: $t(`nav.${item.name}`), n: item.count }) : $t(`nav.${item.name}`)"
          >
            <span class="relative">
              <v-icon :icon="item.icon" size="26" />
              <span v-if="item.count > 0" class="badge">{{ item.count > 99 ? '99+' : item.count }}</span>
            </span>
          </RouterLink>
        </template>
        <v-menu v-if="session.user">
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
    </div>
  </header>
</template>

<style scoped>
.nav-link {
  padding-block: 10px;
  color: var(--color-ink);
  font-weight: 600;
  text-decoration: none;
}
.nav-link:hover,
.nav-link.router-link-active {
  color: var(--color-turf);
}
.nav-link:focus-visible {
  outline: 3px solid var(--color-turf);
  outline-offset: 3px;
}
.icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 8px;
  color: var(--color-ink);
}
.icon:hover,
.icon.router-link-active {
  color: var(--color-turf);
}
.icon:focus-visible {
  outline: 3px solid var(--color-turf);
  outline-offset: -2px;
}
.account {
  display: flex;
  border-radius: 50%;
  cursor: pointer;
}
.account:focus-visible {
  outline: 3px solid var(--color-turf);
  outline-offset: 2px;
}
</style>
