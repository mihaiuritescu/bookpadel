<script setup lang="ts">
import { computed } from 'vue';
import { currentLocale } from '@/plugins/i18n.ts';
import GoogleLogo from './GoogleLogo.vue';

// Not a button: logging in with Google is a trip to Google and back, made by the server (see
// apps/api/src/modules/auth/google.ts), so it is a link. `next` is where to go afterwards.
const props = defineProps<{ next?: string }>();
const href = computed(() => {
  const query = new URLSearchParams({ locale: currentLocale(), ...(props.next && { next: props.next }) });
  return `/api/auth/google/start?${query}`;
});
</script>

<template>
  <a :href="href" class="google" data-google-login>
    <GoogleLogo />
    <span>{{ $t('google.continue') }}</span>
  </a>
</template>

<style scoped>
.google {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  min-height: 52px;
  padding: 0 24px;
  border-radius: var(--radius-pill);
  background: var(--c-surface-variant);
  box-shadow: inset 0 0 0 1px var(--c-line-strong);
  color: var(--c-text);
  font-weight: 650;
  text-decoration: none;
  transition: background var(--motion-fast) var(--motion-ease);
}
.google:hover {
  background: var(--c-surface-strong);
}
.google:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: 2px;
}
</style>
