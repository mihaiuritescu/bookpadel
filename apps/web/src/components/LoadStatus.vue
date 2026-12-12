<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

// Tells screen readers about a wait, once, and only if it is noticeable.
const props = defineProps<{ busy: boolean }>();
const { t } = useI18n();
const text = ref('');
let timer: ReturnType<typeof setTimeout>;

watch(
  () => props.busy,
  (busy) => {
    clearTimeout(timer);
    text.value = '';
    if (busy) timer = setTimeout(() => (text.value = t('common.loading')), 400);
  },
  { immediate: true },
);
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <span role="status" class="visually-hidden">{{ text }}</span>
</template>
