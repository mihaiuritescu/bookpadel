import { DEFAULT_LOCALE, LOCALES, type Locale } from '@bookpadel/shared';
import { createI18n } from 'vue-i18n';

const STORAGE_KEY = 'bookpadel.locale';

const isLocale = (value: unknown): value is Locale => LOCALES.includes(value as Locale);

/** Last choice on this device, then the browser's language, then Romanian. */
function initialLocale(): Locale {
  const candidates = [localStorage.getItem(STORAGE_KEY), ...navigator.languages.map((tag) => tag.slice(0, 2))];
  return candidates.find(isLocale) ?? DEFAULT_LOCALE;
}

export const i18n = createI18n({
  legacy: false,
  locale: initialLocale(),
  messages: {},
  // Only the language in use is loaded, and both have the same keys (a test makes sure), so there is nothing to fall back to.
  fallbackLocale: false,
  pluralRules: {
    // "o oră | 4 ore | 24 de ore"
    ro: (amount, forms) => {
      // With four forms the first one is for "none".
      const offset = forms === 4 ? 1 : 0;
      if (offset === 1 && amount === 0) return 0;
      if (amount === 1) return offset;
      const tail = amount % 100;
      return offset + (amount === 0 || (tail > 0 && tail < 20) ? 1 : 2);
    },
  },
});

export const currentLocale = (): Locale => i18n.global.locale.value as Locale;

/** Each language is its own file, fetched the first time it is wanted. */
const loaders: Record<Locale, () => Promise<Record<string, unknown>>> = {
  ro: async () => ({ ...(await import('@/locales/ro.ts')).ro, $vuetify: (await import('vuetify/locale')).ro }),
  en: async () => ({ ...(await import('@/locales/en.ts')).en, $vuetify: (await import('vuetify/locale')).en }),
};
const loaded = new Set<Locale>();
async function load(locale: Locale): Promise<void> {
  if (loaded.has(locale)) return;
  i18n.global.setLocaleMessage(locale, (await loaders[locale]()) as never);
  loaded.add(locale);
}

/** The words of the language the page starts in; the page is shown once they are here. */
export const loadInitialLocale = () => load(currentLocale());

let latest = 0;
export async function applyLocale(locale: Locale): Promise<void> {
  const mine = ++latest;
  await load(locale);
  if (mine !== latest) return;
  i18n.global.locale.value = locale;
  document.documentElement.lang = locale;
  localStorage.setItem(STORAGE_KEY, locale);
}

document.documentElement.lang = currentLocale();
