import { useI18n } from 'vue-i18n';
import { createVuetify } from 'vuetify';
import { aliases, mdi } from 'vuetify/iconsets/mdi-svg';
import { createVueI18nAdapter } from 'vuetify/locale/adapters/vue-i18n';
import { i18n } from './i18n.ts';

// Every field looks the same.
const field = { variant: 'outlined', color: 'primary', rounded: 'lg', bgColor: 'surface' } as const;

export const vuetify = createVuetify({
  locale: { adapter: createVueI18nAdapter({ i18n: i18n as never, useI18n }) },
  icons: { defaultSet: 'mdi', aliases, sets: { mdi } },
  theme: {
    defaultTheme: 'light',
    themes: {
      // Keep in step with the colours in styles/main.css.
      light: {
        dark: false,
        colors: {
          background: '#f1f6f2',
          'on-background': '#12251c',
          surface: '#ffffff',
          'on-surface': '#12251c',
          primary: '#0d5238',
          secondary: '#d8f03f',
          'on-secondary': '#083725',
          error: '#b3261e',
          success: '#17704d',
          warning: '#8a5300',
        },
      },
    },
  },
  defaults: {
    VBtn: { variant: 'flat', rounded: 'lg', minHeight: 44 },
    VTextField: field,
    VTextarea: field,
    VAutocomplete: field,
    VSelect: field,
    VCard: { rounded: 'lg', VCardActions: { VBtn: { slim: false } } },
    VAlert: { variant: 'tonal', rounded: 'lg' },
  },
});
