<script setup lang="ts">
import { DAY_MINUTES, formatTime, SLOT_MINUTES } from '@bookpadel/shared';

// A native select: phones show their own wheel for it.
const props = defineProps<{ label: string; kind: 'start' | 'end'; invalid?: boolean }>();
const model = defineModel<number>({ required: true });

const first = props.kind === 'start' ? 0 : SLOT_MINUTES;
const options = Array.from({ length: DAY_MINUTES / SLOT_MINUTES }, (_, index) => first + index * SLOT_MINUTES);
</script>

<template>
  <select v-model="model" class="select" :aria-label="label" :aria-invalid="invalid || undefined">
    <option v-for="minutes in options" :key="minutes" :value="minutes">{{ formatTime(minutes) }}</option>
  </select>
</template>
