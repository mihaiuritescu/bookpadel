<script setup lang="ts">
import { clubInvoicingSchema, VAT_RATES, type ClubInvoicingResponse, type County } from '@bookpadel/shared';
import { useI18n } from 'vue-i18n';
import { clubInvoicingApi } from '@/api/billing.ts';
import CompanyFields from '@/components/billing/CompanyFields.vue';
import { useForm } from '@/composables/useForm.ts';
import { useToastStore } from '@/stores/toast.ts';

const props = defineProps<{ invoicing: ClubInvoicingResponse }>();
const emit = defineEmits<{ saved: [invoicing: ClubInvoicingResponse] }>();
const toast = useToastStore();
const { t } = useI18n();
const { details } = props.invoicing;
const rates = VAT_RATES.map((rate) => ({ value: rate, title: `${rate}%` }));

const { values, errors, formError, pending, onSubmit } = useForm(
  clubInvoicingSchema,
  {
    cui: details?.cui ?? '',
    name: details?.name ?? '',
    regNumber: (details?.regNumber ?? '') as string | null,
    county: (details?.county ?? null) as County | null,
    city: details?.city ?? '',
    address: details?.address ?? '',
    paysVat: details?.paysVat ?? false,
    vatRate: (details?.vatRate ?? null) as (typeof VAT_RATES)[number] | null,
    series: details?.series ?? '',
    nextNumber: details?.nextNumber ?? 1,
  },
  async (input) => {
    emit('saved', await clubInvoicingApi.save(input));
    toast.show(t('common.saved'));
  },
);
</script>

<template>
  <form novalidate class="flex max-w-xl flex-col gap-3" @submit.prevent="onSubmit">
    <v-alert v-if="formError" type="error" role="alert">{{ formError }}</v-alert>
    <CompanyFields :values="values" :errors="errors" @found="(company) => (values.paysVat = company.paysVat)" />
    <v-switch v-model="values.paysVat" :label="$t('clubInvoicing.paysVat')" color="primary" hide-details />
    <v-select
      v-if="values.paysVat"
      v-model="values.vatRate"
      :items="rates"
      :label="$t('clubInvoicing.vatRate')"
      :hint="$t('clubInvoicing.vatRateHint')"
      persistent-hint
      :error-messages="errors.vatRate"
    />
    <div class="mt-2 grid gap-3 sm:grid-cols-2">
      <v-text-field
        v-model="values.series"
        :label="$t('clubInvoicing.series')"
        :hint="$t('clubInvoicing.seriesHint')"
        persistent-hint
        :error-messages="errors.series"
      />
      <v-text-field
        v-model.number="values.nextNumber"
        :label="$t('clubInvoicing.nextNumber')"
        inputmode="numeric"
        :error-messages="errors.nextNumber"
      />
    </div>
    <div class="mt-3">
      <v-btn type="submit" color="primary" size="large" :loading="pending">{{ $t('common.save') }}</v-btn>
    </div>
  </form>
</template>
