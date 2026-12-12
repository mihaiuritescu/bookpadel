import { DEFAULT_LOCALE, LOCALES, type Locale } from '@bookpadel/shared';
import { createI18n } from 'vue-i18n';
import { en as vuetifyEn, ro as vuetifyRo } from 'vuetify/locale';
import { en } from '@/locales/en.ts';
import { ro } from '@/locales/ro.ts';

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
  fallbackLocale: DEFAULT_LOCALE,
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
  messages: {
    ro: { ...ro, $vuetify: vuetifyRo },
    en: { ...en, $vuetify: vuetifyEn },
  },
});

export const currentLocale = (): Locale => i18n.global.locale.value as Locale;

export function applyLocale(locale: Locale): void {
  i18n.global.locale.value = locale;
  document.documentElement.lang = locale;
  localStorage.setItem(STORAGE_KEY, locale);
}

document.documentElement.lang = currentLocale();
