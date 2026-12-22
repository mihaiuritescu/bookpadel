import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import { vuetify } from '@/plugins/vuetify.ts';
import { themes, type ThemeName } from '@/styles/tokens.ts';

export const THEME_PREFERENCES = ['system', 'light', 'dark'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

/** Read by `public/theme-init.js` too, before the page is drawn. */
const STORAGE_KEY = 'bookpadel.theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

const isPreference = (value: unknown): value is ThemePreference => THEME_PREFERENCES.includes(value as ThemePreference);

function saved(): ThemePreference {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return isPreference(value) ? value : 'system';
  } catch {
    return 'system';
  }
}

/** Light, dark, or whatever the device prefers. The choice stays on this device. */
export const useThemeStore = defineStore('theme', () => {
  const preference = ref<ThemePreference>(saved());
  const query = matchMedia(DARK_QUERY);
  const systemIsDark = ref(query.matches);
  query.addEventListener('change', (event) => (systemIsDark.value = event.matches));

  const theme = computed<ThemeName>(() =>
    preference.value === 'system' ? (systemIsDark.value ? 'dark' : 'light') : preference.value,
  );

  watch(
    theme,
    (name) => {
      document.documentElement.dataset.theme = name;
      vuetify.theme.global.name.value = name;
      // The colour of the browser's own bar on phones.
      let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
      if (!meta) {
        meta = document.createElement('meta');
        meta.name = 'theme-color';
        document.head.append(meta);
      }
      meta.content = themes[name].background;
    },
    { immediate: true },
  );

  function choose(next: ThemePreference) {
    preference.value = next;
    try {
      if (next === 'system') localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Private browsing: the choice lasts until the page is closed.
    }
  }

  return { preference, theme, choose };
});
