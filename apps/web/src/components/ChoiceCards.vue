<script setup lang="ts" generic="T extends string">
import { useId } from 'vue';

defineProps<{ legend: string; options: { value: T; title: string; hint?: string }[] }>();
const model = defineModel<T>({ required: true });
const name = useId();
</script>

<template>
  <fieldset>
    <legend class="mb-2 font-semibold">{{ legend }}</legend>
    <div class="flex flex-wrap gap-2">
      <label v-for="option in options" :key="option.value" class="choice flex-1">
        <input v-model="model" type="radio" :name="name" :value="option.value" class="visually-hidden" />
        <strong>{{ option.title }}</strong>
        <span v-if="option.hint" class="text-sm">{{ option.hint }}</span>
      </label>
    </div>
  </fieldset>
</template>
