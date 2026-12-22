<script setup lang="ts">
import { WEEKDAYS } from '@bookpadel/shared';
import { useFormat } from '@/composables/useFormat.ts';

defineProps<{ legend: string }>();
const model = defineModel<number[]>({ required: true });
const { weekday } = useFormat();
</script>

<template>
  <fieldset>
    <legend class="visually-hidden">{{ legend }}</legend>
    <div class="flex">
      <label v-for="day in WEEKDAYS" :key="day">
        <input v-model="model" type="checkbox" :value="day" class="visually-hidden" :aria-label="weekday(day, 'long')" />
        <span aria-hidden="true">{{ weekday(day, 'short') }}</span>
      </label>
    </div>
  </fieldset>
</template>

<style scoped>
label {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  margin-left: -1px;
  border: 1px solid var(--c-line-strong);
  background: var(--c-surface);
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
}
label:first-child {
  border-radius: var(--radius-sm) 0 0 var(--radius-sm);
}
label:last-child {
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
}
label:hover {
  background: var(--c-surface-variant);
}
label:has(:checked) {
  background: var(--c-brand);
  color: var(--c-on-brand);
}
label:has(:focus-visible) {
  z-index: 1;
  outline: 3px solid var(--c-focus);
  outline-offset: 2px;
}
</style>
