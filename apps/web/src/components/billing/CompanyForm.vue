<script setup lang="ts">
import { billingCompanySchema, type BillingCompany, type County } from '@bookpadel/shared';
import { useI18n } from 'vue-i18n';
import { billingApi } from '@/api/billing.ts';
import { useForm } from '@/composables/useForm.ts';
import { useBillingStore } from '@/stores/billing.ts';
import { useToastStore } from '@/stores/toast.ts';
import CompanyFields from './CompanyFields.vue';

const props = defineProps<{ company: BillingCompany | null }>();
const emit = defineEmits<{ saved: [] }>();
const store = useBillingStore();
const toast = useToastStore();
const { t } = useI18n();

const { values, errors, formError, pending, onSubmit } = useForm(
  billingCompanySchema,
  {
    cui: props.company?.cui ?? '',
    name: props.company?.name ?? '',
    regNumber: (props.company?.regNumber ?? '') as string | null,
    county: (props.company?.county ?? null) as County | null,
    city: props.company?.city ?? '',
    address: props.company?.address ?? '',
  },
  async (input) => {
    await store.apply(billingApi.saveCompany(input));
    toast.show(t('common.saved'));
    emit('saved');
  },
);
</script>

<template>
  <form novalidate class="flex flex-col gap-3" @submit.prevent="onSubmit">
    <v-alert v-if="formError" type="error" role="alert">{{ formError }}</v-alert>
    <CompanyFields :values="values" :errors="errors" />
    <div class="flex flex-wrap gap-3">
      <v-btn type="submit" color="primary" :loading="pending">{{ $t('billing.saveCompany') }}</v-btn>
      <slot />
    </div>
  </form>
</template>
