<script setup lang="ts">
import { BILL_TO, COUNTIES } from '@bookpadel/shared';
import { computed, onMounted, ref, useId, watch } from 'vue';
import LoadState from '@/components/LoadState.vue';
import Skel from '@/components/Skel.vue';
import { useBillingStore } from '@/stores/billing.ts';
import { useSessionStore } from '@/stores/session.ts';
import CompanyForm from './CompanyForm.vue';
import PersonForm from './PersonForm.vue';

// Who the invoice of a payment is for. The choice and what is missing are in the store.
const store = useBillingStore();
const session = useSessionStore();
const name = useId();
onMounted(() => {
  if (!store.details) void store.load();
});

const isEditing = ref(false);
watch(
  () => store.billTo,
  () => {
    isEditing.value = false;
  },
);

const summary = computed(() => {
  const saved = store.details?.[store.billTo];
  if (!saved) return null;
  const { user } = session;
  const buyer = 'cui' in saved ? `${saved.name}, CUI ${saved.cui}` : `${user?.firstName} ${user?.lastName}`;
  return { buyer, address: `${saved.address}, ${saved.city}, ${COUNTIES[saved.county]}` };
});
</script>

<template>
  <fieldset>
    <legend class="mb-2 font-semibold">{{ $t('billing.title') }}</legend>
    <div class="grid grid-cols-2 gap-2">
      <label v-for="option in BILL_TO" :key="option" class="choice items-center text-center">
        <input v-model="store.billTo" type="radio" :name="name" :value="option" class="visually-hidden" />
        <strong>{{ $t(`billing.to.${option}`) }}</strong>
      </label>
    </div>
    <LoadState v-if="!store.details" :failed="store.failed" class="mt-3" @retry="store.load">
      <p><Skel width="60%" /><br /><Skel width="85%" /></p>
    </LoadState>
    <p v-else-if="summary && !isEditing" class="mt-3 text-sm">
      <strong class="wrap-anywhere">{{ summary.buyer }}</strong><br />
      <span class="wrap-anywhere">{{ summary.address }}</span><br />
      <button type="button" class="link" @click="isEditing = true">{{ $t('billing.change') }}</button>
    </p>
    <div v-else class="mt-3">
      <p v-if="!summary" class="mb-3 text-sm">{{ $t(`billing.needed.${store.billTo}`) }}</p>
      <PersonForm v-if="store.billTo === 'person'" :person="store.details.person" @saved="isEditing = false" />
      <CompanyForm v-else :company="store.details.company" @saved="isEditing = false" />
    </div>
  </fieldset>
</template>
