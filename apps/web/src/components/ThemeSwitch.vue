<script setup lang="ts">
import { mdiMonitor, mdiThemeLightDark, mdiWeatherNight, mdiWhiteBalanceSunny } from '@mdi/js';
import { THEME_PREFERENCES, useThemeStore, type ThemePreference } from '@/stores/theme.ts';

const theme = useThemeStore();
const icons: Record<ThemePreference, string> = { system: mdiMonitor, light: mdiWhiteBalanceSunny, dark: mdiWeatherNight };
</script>

<template>
  <v-menu>
    <template #activator="{ props }">
      <v-btn v-bind="props" :icon="mdiThemeLightDark" variant="text" :aria-label="$t('theme.label')" />
    </template>
    <v-list min-width="180" role="radiogroup" :aria-label="$t('theme.label')">
      <v-list-item
        v-for="option in THEME_PREFERENCES"
        :key="option"
        role="radio"
        :aria-checked="theme.preference === option"
        :active="theme.preference === option"
        :prepend-icon="icons[option]"
        :title="$t(`theme.${option}`)"
        @click="theme.choose(option)"
      />
    </v-list>
  </v-menu>
</template>
