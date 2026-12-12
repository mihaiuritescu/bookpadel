<script setup lang="ts">
import { organiserShareOf, shareOf, type PaymentMode } from '@bookpadel/shared';
import { computed, useId } from 'vue';
import { useFormat } from '@/composables/useFormat.ts';

const props = defineProps<{ options: PaymentMode[]; price: number; capacity: number; due: string }>();
const model = defineModel<PaymentMode>({ required: true });
const { price: format } = useFormat();
const name = useId();

const mine = computed(() => organiserShareOf(props.price, props.capacity));
const amounts = computed(() => ({ split: format(mine.value), full: format(props.price), club: '' }));
</script>

<template>
  <fieldset>
    <legend class="mb-2 font-semibold">{{ $t('pay.title') }}</legend>
    <div class="flex flex-col gap-2">
      <label v-for="mode in options" :key="mode" class="choice">
        <input v-model="model" type="radio" :name="name" :value="mode" class="visually-hidden" />
        <strong>{{ $t(`pay.${mode}`) }}</strong>
        <span class="text-sm">{{ $t(`pay.${mode}Now`, { amount: amounts[mode] }) }}</span>
      </label>
    </div>
    <!-- What people agree to by continuing. -->
    <p v-if="model === 'split'" class="mt-3 text-sm">
      {{ $t('pay.splitTerms', { share: format(shareOf(price, capacity)), due, rest: format(price - mine) }) }}
    </p>
  </fieldset>
</template>
