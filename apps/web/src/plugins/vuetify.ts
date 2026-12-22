import { useI18n } from 'vue-i18n';
import { createVuetify } from 'vuetify';
import { aliases, mdi } from 'vuetify/iconsets/mdi-svg';
import { createVueI18nAdapter } from 'vuetify/locale/adapters/vue-i18n';
import { vuetifyColors } from '@/styles/tokens.ts';
import { i18n } from './i18n.ts';

// Every field looks the same.
// Corners come from the radius tokens, in styles/main.css.
const field = { variant: 'outlined', color: 'primary', bgColor: 'surface' } as const;

export const vuetify = createVuetify({
  locale: { adapter: createVueI18nAdapter({ i18n: i18n as never, useI18n }) },
  icons: { defaultSet: 'mdi', aliases, sets: { mdi } },
  // The colours come from the same tokens as the CSS. The active theme is set by the theme store.
  theme: {
    defaultTheme: 'light',
    themes: {
      light: { dark: false, colors: vuetifyColors('light') },
      dark: { dark: true, colors: vuetifyColors('dark') },
    },
  },
  defaults: {
    VBtn: { variant: 'flat', minHeight: 44 },
    VTextField: field,
    VTextarea: field,
    VAutocomplete: field,
    VSelect: field,
    VCard: { VCardActions: { VBtn: { slim: false } } },
    VAlert: { variant: 'tonal' },
  },
});
