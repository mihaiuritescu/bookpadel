<script setup lang="ts">
import { cuiSchema, type CompanyInfo, type County } from '@bookpadel/shared';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { billingApi } from '@/api/billing.ts';
import { useAction } from '@/composables/useAction.ts';
import AddressFields from './AddressFields.vue';

// Part of a larger form: changes the values it is given.
const props = defineProps<{
  values: { cui: string; name: string; regNumber: string | null; county: County | null; city: string; address: string };
  errors: Record<string, string>;
}>();
const emit = defineEmits<{ found: [company: CompanyInfo] }>();
const { t } = useI18n();
const { pending, run } = useAction();

const cui = computed(() => cuiSchema.safeParse(props.values.cui).data);

const find = () =>
  run(async () => {
    const company = await billingApi.findCompany(cui.value!);
    const { name, regNumber, county, city, address } = company;
    Object.assign(props.values, { name, regNumber, county, city, address });
    emit('found', company);
  }, t('billing.found'));
</script>

<template>
  <div class="flex items-start gap-3">
    <v-text-field v-model="values.cui" :label="$t('billing.cui')" class="min-w-0 grow" :error-messages="errors.cui" />
    <v-btn variant="outlined" color="primary" height="56" :disabled="!cui" :loading="pending" @click="find">{{ $t('billing.find') }}</v-btn>
  </div>
  <v-text-field v-model="values.name" :label="$t('billing.companyName')" autocomplete="organization" :error-messages="errors.name" />
  <v-text-field v-model="values.regNumber" :label="$t('billing.regNumber')" :error-messages="errors.regNumber" />
  <AddressFields :values="values" :errors="errors" />
</template>
