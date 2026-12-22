<script setup lang="ts">
import type { PreferredSide } from '@bookpadel/shared';
import { useId } from 'vue';

defineProps<{ error?: string }>();
const model = defineModel<PreferredSide | null>({ required: true });
const name = useId();
const covers = (side: PreferredSide) => model.value === side || model.value === 'both';
</script>

<template>
  <fieldset>
    <legend class="mb-3 font-semibold">{{ $t('side.label') }}</legend>
    <div class="max-w-72">
      <div class="court">
        <!-- Half a court to scale, 10 x 10 m, seen by the player: net on top, service line 6.95 m from it. -->
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <path d="M0 69.5H100M50 0V72" stroke="var(--c-court-line)" stroke-width="0.9" fill="none" />
          <path d="M0 0.8H100" stroke="var(--c-court-line)" stroke-width="1.6" stroke-dasharray="1.5 1" />
        </svg>
        <label v-for="side in ['left', 'right'] as const" :key="side" :class="{ covered: covers(side) }">
          <input v-model="model" type="radio" :name="name" :value="side" class="visually-hidden" />
          <span class="player" />
          {{ $t(`side.${side}`) }}
        </label>
      </div>
      <label class="both" :class="{ covered: model === 'both' }">
        <input v-model="model" type="radio" :name="name" value="both" class="visually-hidden" />
        {{ $t('side.both') }}
      </label>
    </div>
    <p v-if="error" class="mt-2 text-sm text-[rgb(var(--v-theme-error))]" role="alert">{{ error }}</p>
  </fieldset>
</template>

<style scoped>
.court {
  position: relative;
  display: grid;
  grid-template-columns: 1fr 1fr;
  aspect-ratio: 1;
  overflow: hidden;
  border: 3px solid var(--c-court-deep);
  border-radius: var(--radius-md);
  background: var(--c-court-surface);
}
.court svg {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.court label {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--c-court-line);
  font-weight: 650;
  cursor: pointer;
  transition: background-color 120ms;
}
.court label:hover {
  background: rgb(255 255 255 / 0.1);
}
.court label.covered {
  background: var(--c-inverse);
  color: var(--c-on-inverse);
}
.player {
  width: 26px;
  height: 26px;
  border: 2px solid var(--c-surface);
  border-radius: 50%;
}
.covered .player {
  border-color: var(--c-ball);
  background: var(--c-ball);
}
.both {
  display: block;
  position: relative;
  margin-top: 8px;
  padding: 10px;
  border: 2px solid var(--c-line);
  border-radius: var(--radius-pill);
  background: transparent;
  font-weight: 650;
  text-align: center;
  cursor: pointer;
}
.both:hover {
  border-color: var(--c-focus);
}
.both.covered {
  border-color: var(--c-inverse);
  background: var(--c-inverse);
  color: var(--c-on-inverse);
}
label:has(:focus-visible) {
  outline: 3px solid var(--c-ball);
  outline-offset: -6px;
}
.both:has(:focus-visible) {
  outline-color: var(--c-focus);
  outline-offset: 2px;
}
</style>
