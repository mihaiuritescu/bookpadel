<script setup lang="ts" generic="T extends string | number">
import { ref } from 'vue';

const props = defineProps<{ options: { value: T; label: string }[]; label: string }>();
const model = defineModel<T>({ required: true });
const buttons = ref<HTMLButtonElement[]>([]);

// A radio group: arrows move the choice, and only the chosen one is in the tab order.
function move(event: KeyboardEvent, index: number) {
  const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
  if (!step) return;
  event.preventDefault();
  const next = (index + step + props.options.length) % props.options.length;
  model.value = props.options[next]!.value;
  buttons.value[next]?.focus();
}
</script>

<template>
  <div role="radiogroup" :aria-label="label" class="segmented">
    <button
      v-for="(option, index) in options"
      :key="option.value"
      ref="buttons"
      type="button"
      role="radio"
      :aria-checked="model === option.value"
      :tabindex="model === option.value ? 0 : -1"
      :class="{ on: model === option.value }"
      @click="model = option.value"
      @keydown="move($event, index)"
    >
      {{ option.label }}
    </button>
  </div>
</template>

<style scoped>
.segmented {
  display: inline-flex;
  gap: 4px;
  padding: 4px;
  border-radius: var(--radius-pill);
  background: var(--c-surface-variant);
}
button {
  min-height: 40px;
  padding: 0 18px;
  border-radius: var(--radius-pill);
  color: var(--c-text-muted);
  font: inherit;
  font-weight: 650;
  cursor: pointer;
  transition: background var(--motion-fast) var(--motion-ease), color var(--motion-fast) var(--motion-ease);
}
button.on {
  background: var(--c-brand);
  color: var(--c-on-brand);
}
button:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: 2px;
}
</style>
