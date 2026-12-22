<script setup lang="ts">
import { addDays, weekdayOf } from '@bookpadel/shared';
import { computed, nextTick, onMounted, useId, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { useFormat } from '@/composables/useFormat.ts';

const props = defineProps<{ from: string; days: number }>();
const model = defineModel<string>({ required: true });
const { locale } = useI18n();
const { weekday, day } = useFormat();
const strip = useTemplateRef('strip');
const name = useId();

const month = (date: string) =>
  new Intl.DateTimeFormat(locale.value, { month: 'short', timeZone: 'UTC' }).format(new Date(date)).replace('.', '');
const dates = computed(() => Array.from({ length: props.days + 1 }, (_, index) => addDays(props.from, index)));

onMounted(async () => {
  await nextTick();
  const chosen = strip.value?.querySelector<HTMLElement>('label:has(:checked)');
  if (strip.value && chosen) strip.value.scrollLeft = chosen.offsetLeft - strip.value.offsetLeft - 60;
});
</script>

<template>
  <fieldset>
    <legend class="mb-2 font-semibold">{{ $t('book.day') }}</legend>
    <div ref="strip" class="strip">
      <label v-for="(date, index) in dates" :key="date" :class="{ weekend: weekdayOf(date) > 5 }">
        <input v-model="model" type="radio" :name="name" :value="date" class="visually-hidden" :aria-label="day(date)" />
        <span aria-hidden="true">{{ index === 0 ? $t('book.today') : weekday(weekdayOf(date), 'short') }}</span>
        <strong aria-hidden="true">{{ Number(date.slice(8)) }}</strong>
        <span aria-hidden="true">{{ month(date) }}</span>
      </label>
    </div>
  </fieldset>
</template>

<style scoped>
.strip {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding: 3px 3px 10px;
  margin-inline: -3px;
  scrollbar-width: thin;
}
label {
  position: relative;
  display: flex;
  flex: 0 0 56px;
  flex-direction: column;
  align-items: center;
  padding: 7px 0;
  border: 1px solid var(--c-line);
  border-radius: var(--radius-sm);
  background: var(--c-surface);
  font-size: 0.8125rem;
  line-height: 1.25;
  cursor: pointer;
}
.weekend {
  background: var(--c-surface-variant);
}
label:hover {
  border-color: var(--c-focus);
}
strong {
  font-size: 1.25rem;
}
label:has(:checked) {
  border-color: var(--c-inverse);
  background: var(--c-inverse);
  color: var(--c-on-inverse);
}
label:has(:focus-visible) {
  outline: 3px solid var(--c-focus);
}
</style>
