<script setup lang="ts">
import { LEVEL_MAX, LEVEL_MIN, LEVEL_STEP } from '@bookpadel/shared';
import { computed, useId } from 'vue';
import { useI18n } from 'vue-i18n';

defineProps<{ error?: string }>();
const model = defineModel<number | null>({ required: true });
const { t, n } = useI18n();
const name = useId();

const levels = Array.from(
  { length: (LEVEL_MAX - LEVEL_MIN) / LEVEL_STEP + 1 },
  (_, index) => LEVEL_MIN + index * LEVEL_STEP,
);
const format = (level: number) => n(level, { minimumFractionDigits: 1 });

const description = computed(() => {
  if (model.value === null) return t('level.pick');
  const base = Math.floor(model.value);
  const text = t(`level.descriptions.${base}`);
  return model.value === base ? text : `${t('level.between', { from: base, to: base + 1 })} ${text}`;
});
</script>

<template>
  <fieldset :aria-describedby="`${name}-about`">
    <legend class="mb-3 font-semibold">{{ $t('level.label') }}</legend>
    <div class="scale">
      <label v-for="(level, index) in levels" :key="level" :class="{ reached: model !== null && level <= model }">
        <input v-model="model" type="radio" :name="name" :value="level" class="visually-hidden" :aria-label="format(level)" />
        <span class="bar" :style="{ height: `${18 + index * 5}px` }" />
        <span class="number" aria-hidden="true">{{ Number.isInteger(level) ? level : '' }}</span>
      </label>
    </div>
    <div :id="`${name}-about`" class="mt-3 flex min-h-24 gap-4" aria-live="polite">
      <strong class="value">{{ model === null ? '–' : format(model) }}</strong>
      <p class="pt-1">
        <strong v-if="model !== null" class="block">{{ $t(`level.names.${Math.floor(model)}`) }}</strong>
        <span class="text-muted">{{ description }}</span>
      </p>
    </div>
    <p v-if="error" class="text-sm text-[rgb(var(--v-theme-error))]" role="alert">{{ error }}</p>
  </fieldset>
</template>

<style scoped>
.scale {
  display: grid;
  grid-template-columns: repeat(13, 1fr);
}
label {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  height: 104px;
  padding-inline: 2px;
  cursor: pointer;
}
.bar {
  border-radius: var(--radius-pill);
  background: var(--c-surface-strong);
  transition: background-color 120ms;
}
label:hover .bar {
  background: var(--c-line-strong);
}
.reached .bar,
.reached:hover .bar {
  background: var(--c-brand);
}
label:has(:checked) .bar {
  background: var(--c-ball);
  box-shadow: inset 0 0 0 2px var(--c-accent);
}
label:has(:focus-visible) .bar {
  outline: 3px solid var(--c-focus);
  outline-offset: 2px;
}
.number {
  height: 22px;
  font-size: 0.8125rem;
  line-height: 22px;
  text-align: center;
  color: var(--c-text-muted);
}
.value {
  display: grid;
  flex: none;
  place-items: center;
  align-self: flex-start;
  min-width: 5.5rem;
  padding: 14px 12px;
  border-radius: var(--radius-md);
  background: var(--c-ball);
  color: var(--c-on-ball);
  font-size: 2.25rem;
  font-variant-numeric: tabular-nums;
  font-weight: 800;
  line-height: 1;
}
</style>
