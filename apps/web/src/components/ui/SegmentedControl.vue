<script setup lang="ts" generic="T extends string | number">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = defineProps<{ options: { value: T; label: string }[]; label: string; stretch?: boolean }>();
const model = defineModel<T>({ required: true });
const buttons = ref<HTMLButtonElement[]>([]);
const root = ref<HTMLElement>();

// One pill slides under the options. It is placed from the chosen button's own box, so options of different
// widths, and a control that is stretched across a phone, both work.
const thumb = ref({ x: 0, width: 0 });
// The first placement must not slide in from the corner.
const isReady = ref(false);
function place() {
  const index = props.options.findIndex((option) => option.value === model.value);
  const button = buttons.value[index];
  if (!button) return;
  thumb.value = { x: button.offsetLeft, width: button.offsetWidth };
}
let observer: ResizeObserver | undefined;
onMounted(async () => {
  await nextTick();
  place();
  // After the first paint, so that only later changes are animated.
  requestAnimationFrame(() => (isReady.value = true));
  observer = new ResizeObserver(place);
  if (root.value) observer.observe(root.value);
  void document.fonts?.ready.then(place);
});
onBeforeUnmount(() => observer?.disconnect());
watch([model, () => props.options], () => void nextTick(place), { flush: 'post' });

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
  <div ref="root" role="radiogroup" :aria-label="label" class="segmented" :class="{ stretch }">
    <span class="thumb" :class="{ animated: isReady }" :style="{ width: `${thumb.width}px`, transform: `translateX(${thumb.x}px)` }" aria-hidden="true" />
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
  position: relative;
  display: inline-flex;
  gap: 4px;
  padding: 4px;
  border-radius: var(--radius-pill);
  background: var(--c-surface-variant);
}
.thumb {
  position: absolute;
  top: 4px;
  bottom: 4px;
  left: 0;
  border-radius: var(--radius-pill);
  background: var(--c-brand);
  pointer-events: none;
}
.thumb.animated {
  transition:
    transform var(--motion-base) var(--motion-ease),
    width var(--motion-base) var(--motion-ease);
}
button {
  position: relative;
  min-height: 40px;
  padding: 0 18px;
  border-radius: var(--radius-pill);
  color: var(--c-text-muted);
  font: inherit;
  font-weight: 650;
  cursor: pointer;
  transition: color var(--motion-base) var(--motion-ease);
}
button.on {
  color: var(--c-on-brand);
}
button:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: 2px;
}
.stretch {
  display: flex;
  max-width: 100%;
  min-width: 0;
}
.stretch button {
  flex: 1 1 auto;
  min-width: 0;
  padding-inline: 8px;
  white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
  .thumb.animated,
  button {
    transition: none;
  }
}
</style>
