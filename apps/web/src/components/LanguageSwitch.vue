<script setup lang="ts">
import { LOCALES, type Locale } from '@bookpadel/shared';
import { useErrorText } from '@/composables/useErrorText.ts';
import { useSessionStore } from '@/stores/session.ts';
import { useToastStore } from '@/stores/toast.ts';

const names: Record<Locale, string> = { ro: 'Română', en: 'English' };
const session = useSessionStore();
const toast = useToastStore();
const { errorText } = useErrorText();

const change = (locale: Locale) =>
  session.changeLocale(locale).catch((error: unknown) => toast.show(errorText(error), 'error'));
</script>

<template>
  <div role="group" :aria-label="$t('nav.language')" class="flex">
    <button
      v-for="locale in LOCALES"
      :key="locale"
      type="button"
      class="option"
      :lang="locale"
      :aria-label="names[locale]"
      :aria-pressed="$i18n.locale === locale"
      @click="change(locale)"
    >
      {{ locale.toUpperCase() }}
    </button>
  </div>
</template>

<style scoped>
.option {
  min-width: 36px;
  height: 44px;
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--color-muted);
  cursor: pointer;
}
.option[aria-pressed='true'] {
  color: var(--color-court-deep);
  text-decoration: underline;
  text-decoration-thickness: 3px;
  text-decoration-color: var(--color-turf);
  text-underline-offset: 6px;
}
.option:focus-visible {
  outline: 3px solid var(--color-turf);
  outline-offset: -3px;
}
</style>
