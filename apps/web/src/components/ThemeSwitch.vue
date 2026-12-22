<script setup lang="ts">
import { mdiMonitor, mdiThemeLightDark, mdiWeatherNight, mdiWhiteBalanceSunny } from '@mdi/js';
import { ref } from 'vue';
import HeaderMenu from '@/components/HeaderMenu.vue';
import MenuRow from '@/components/MenuRow.vue';
import { THEME_PREFERENCES, useThemeStore, type ThemePreference } from '@/stores/theme.ts';

/** For visitors: once logged in, the theme is in the account menu. */
const theme = useThemeStore();
const open = ref(false);
const icons: Record<ThemePreference, string> = { system: mdiMonitor, light: mdiWhiteBalanceSunny, dark: mdiWeatherNight };
function choose(option: ThemePreference) {
  theme.choose(option);
  open.value = false;
}
</script>

<template>
  <HeaderMenu v-model="open" :title="$t('theme.label')" :width="240">
    <template #activator="{ props }">
      <v-btn v-bind="props" :icon="mdiThemeLightDark" variant="text" :aria-label="$t('theme.label')" />
    </template>
    <div class="rows" role="radiogroup" :aria-label="$t('theme.label')">
      <MenuRow v-for="option in THEME_PREFERENCES" :key="option" :icon="icons[option]" :active="theme.preference === option" role="radio" :aria-checked="theme.preference === option" @click="choose(option)">
        {{ $t(`theme.${option}`) }}
      </MenuRow>
    </div>
  </HeaderMenu>
</template>

<style scoped>
.rows {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px;
}
</style>
