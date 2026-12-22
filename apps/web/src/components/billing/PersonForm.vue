<script setup lang="ts">
import { billingPersonSchema, type BillingPerson, type County } from '@bookpadel/shared';
import { useI18n } from 'vue-i18n';
import { billingApi } from '@/api/billing.ts';
import { useForm } from '@/composables/useForm.ts';
import { useBillingStore } from '@/stores/billing.ts';
import { useToastStore } from '@/stores/toast.ts';
import AddressFields from './AddressFields.vue';

const props = defineProps<{ person: BillingPerson | null }>();
const emit = defineEmits<{ saved: [] }>();
const store = useBillingStore();
const toast = useToastStore();
const { t } = useI18n();

const { values, errors, formError, pending, onSubmit } = useForm(
  billingPersonSchema,
  {
    county: (props.person?.county ?? null) as County | null,
    city: props.person?.city ?? '',
    address: (props.person?.address ?? '') as string | null,
  },
  async (input) => {
    await store.apply(billingApi.savePerson(input));
    toast.show(t('common.saved'));
    emit('saved');
  },
);
</script>

<template>
  <form novalidate class="flex flex-col gap-3" @submit.prevent="onSubmit">
    <v-alert v-if="formError" type="error" role="alert">{{ formError }}</v-alert>
    <AddressFields :values="values" :errors="errors" is-street-optional />
    <div class="flex flex-wrap gap-3">
      <v-btn type="submit" color="primary" :loading="pending">{{ $t('billing.savePerson') }}</v-btn>
      <slot />
    </div>
  </form>
</template>
