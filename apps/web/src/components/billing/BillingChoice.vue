<script setup lang="ts">
import { BILL_TO, type BillTo } from '@bookpadel/shared';
import { computed, ref, useId, watch } from 'vue';
import LoadState from '@/components/LoadState.vue';
import Skel from '@/components/Skel.vue';
import { useBillingStore } from '@/stores/billing.ts';
import { useSessionStore } from '@/stores/session.ts';
import { buyerLines } from './buyer-lines.ts';
import CompanyForm from './CompanyForm.vue';
import PersonForm from './PersonForm.vue';

// Who an invoice is for, or that none is needed. What is missing is asked for right here.
const { options = BILL_TO } = defineProps<{
  options?: readonly BillTo[];
  /** Where the page already says what this is about. */
  isTitleHidden?: boolean;
}>();
const billTo = defineModel<BillTo>({ required: true });
const store = useBillingStore();
const session = useSessionStore();
const name = useId();

const isEditing = ref(false);
watch(
  billTo,
  (choice) => {
    isEditing.value = false;
    if (choice !== 'none' && !store.details) void store.load();
  },
  { immediate: true },
);

const summary = computed(() => {
  const saved = billTo.value === 'none' ? null : store.details?.[billTo.value];
  if (!saved) return null;
  const { user } = session;
  return buyerLines({ name: `${user?.firstName} ${user?.lastName}`, ...saved });
});
</script>

<template>
  <fieldset>
    <legend :class="isTitleHidden ? 'visually-hidden' : 'mb-2 font-semibold'">{{ $t('billing.title') }}</legend>
    <div class="grid gap-2" :class="options.length === 3 ? 'grid-cols-3' : 'grid-cols-2'">
      <label v-for="option in options" :key="option" class="choice items-center px-1! text-center text-sm">
        <input v-model="billTo" type="radio" :name="name" :value="option" class="visually-hidden" />
        <strong>{{ $t(`billing.to.${option}`) }}</strong>
      </label>
    </div>
    <template v-if="billTo === 'none'" />
    <LoadState v-else-if="!store.details" :failed="store.failed" class="mt-3" @retry="store.load">
      <p><Skel width="60%" /><br /><Skel width="85%" /></p>
    </LoadState>
    <p v-else-if="summary && !isEditing" class="mt-3 text-sm">
      <span v-for="(line, index) in summary" :key="index" class="block wrap-anywhere" :class="{ 'font-semibold': index === 0 }">{{ line }}</span>
      <button type="button" class="link" @click="isEditing = true">{{ $t('billing.change') }}</button>
    </p>
    <div v-else class="mt-3">
      <p v-if="!summary" class="mb-3 text-sm">{{ $t(`billing.needed.${billTo}`) }}</p>
      <PersonForm v-if="billTo === 'person'" :person="store.details.person" @saved="isEditing = false" />
      <CompanyForm v-else :company="store.details.company" @saved="isEditing = false" />
    </div>
  </fieldset>
</template>
