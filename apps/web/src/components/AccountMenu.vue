<script setup lang="ts">
import { mdiAccountOutline, mdiHomeOutline, mdiLogout } from '@mdi/js';
import { LOCALES, type Locale } from '@bookpadel/shared';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import HeaderMenu from '@/components/HeaderMenu.vue';
import MenuRow from '@/components/MenuRow.vue';
import SegmentedControl from '@/components/ui/SegmentedControl.vue';
import UserAvatar from '@/components/UserAvatar.vue';
import { useErrorText } from '@/composables/useErrorText.ts';
import { useSessionStore } from '@/stores/session.ts';
import { THEME_PREFERENCES, useThemeStore, type ThemePreference } from '@/stores/theme.ts';
import { useToastStore } from '@/stores/toast.ts';

defineProps<{ links: { name: string; label: string; icon: string }[] }>();

/** The account: where you go, how the app looks, and the way out. Language and theme live here once logged in. */
const session = useSessionStore();
const theme = useThemeStore();
const toast = useToastStore();
const route = useRoute();
const router = useRouter();
const { t, locale } = useI18n();
const { errorText } = useErrorText();
const open = ref(false);
// Following a link, or the back button, closes it.
watch(() => route.fullPath, () => (open.value = false));

const isPlayer = computed(() => session.user?.role === 'player');

const names: Record<Locale, string> = { ro: 'Română', en: 'English' };
const languages = LOCALES.map((value) => ({ value, label: names[value] }));
const language = computed({
  get: () => locale.value as Locale,
  set: (value: Locale) => void session.changeLocale(value).catch((error: unknown) => toast.show(errorText(error), 'error')),
});
const themes = THEME_PREFERENCES.map((value) => ({ value, label: t(`theme.short.${value}`) }));
const preference = computed({
  get: () => theme.preference as ThemePreference,
  set: (value: ThemePreference) => theme.choose(value),
});

async function logout() {
  open.value = false;
  try {
    await session.logout();
    await router.push({ name: 'landing' });
  } catch (error) {
    toast.show(errorText(error), 'error');
  }
}
</script>

<template>
  <HeaderMenu v-if="session.user" v-model="open" :title="$t('nav.accountMenu')">
    <template #activator="{ props }">
      <button v-bind="props" type="button" class="account" :aria-label="$t('nav.accountMenu')">
        <UserAvatar :user="session.user" :size="40" />
      </button>
    </template>
    <div class="who">
      <UserAvatar :user="session.user" :size="48" />
      <div class="min-w-0">
        <p class="font-bold wrap-anywhere">{{ session.user.firstName }} {{ session.user.lastName }}</p>
        <p class="text-sm text-muted wrap-anywhere">{{ session.user.email }}</p>
      </div>
    </div>
    <nav class="rows" :aria-label="$t('nav.accountMenu')">
      <MenuRow :to="{ name: 'home' }" :icon="mdiHomeOutline">{{ $t('nav.home') }}</MenuRow>
      <!-- The header has these on a wide screen, and a player's bottom bar on a phone. -->
      <MenuRow v-for="item in links" :key="item.name" :to="{ name: item.name }" :icon="item.icon" :class="isPlayer ? 'hidden! sm:flex! lg:hidden!' : 'lg:hidden!'">
        {{ $t(`nav.${item.label}`) }}
      </MenuRow>
      <MenuRow :to="{ name: 'profile' }" :icon="mdiAccountOutline">{{ $t('nav.profile') }}</MenuRow>
    </nav>
    <div class="looks">
      <p class="label">{{ $t('nav.language') }}</p>
      <SegmentedControl v-model="language" :options="languages" :label="$t('nav.language')" stretch />
      <p class="label">{{ $t('theme.label') }}</p>
      <SegmentedControl v-model="preference" :options="themes" :label="$t('theme.label')" stretch />
    </div>
    <div class="rows foot">
      <MenuRow :icon="mdiLogout" @click="logout">{{ $t('nav.logout') }}</MenuRow>
    </div>
  </HeaderMenu>
</template>

<style scoped>
.account {
  display: flex;
  border-radius: 50%;
  cursor: pointer;
  transition: transform var(--motion-fast) var(--motion-ease);
}
.account:hover {
  transform: scale(1.06);
}
.account:active {
  transform: scale(0.94);
}
.account:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: 2px;
}
.who {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 18px 18px 14px;
}
.rows {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 4px 8px;
}
.looks {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 16px 16px;
  border-block: 1px solid var(--c-line);
  margin-block: 4px;
}
.label {
  color: var(--c-text-muted);
  font-size: 0.8125rem;
  font-weight: 650;
}
.label:not(:first-child) {
  margin-top: 6px;
}
.foot {
  padding-bottom: 8px;
}
</style>
