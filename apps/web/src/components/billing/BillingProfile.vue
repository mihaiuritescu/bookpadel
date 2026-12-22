<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { billingApi } from '@/api/billing.ts';
import LoadState from '@/components/LoadState.vue';
import Skel from '@/components/Skel.vue';
import SegmentedControl from '@/components/ui/SegmentedControl.vue';
import { useAction } from '@/composables/useAction.ts';
import { useBillingStore } from '@/stores/billing.ts';
import { useSessionStore } from '@/stores/session.ts';
import { buyerLines } from './buyer-lines.ts';
import CompanyForm from './CompanyForm.vue';
import PersonForm from './PersonForm.vue';

// On the profile, one set of details is shown at a time. Both stay saved: the switch only changes the view,
// and the choice for each payment is made when paying.
const store = useBillingStore();
const session = useSessionStore();
const { t } = useI18n();
const removal = useAction();

type Kind = 'person' | 'company';
const kind = ref<Kind>('person');
const isEditing = ref(false);
const options = computed(() => (['person', 'company'] as const).map((value) => ({ value, label: t(`billing.to.${value}`) })));

// Starts on the company only for someone who has one and no personal address.
let isStarted = false;
watch(
  () => store.details,
  (details) => {
    if (!details || isStarted) return;
    isStarted = true;
    kind.value = !details.person && details.company ? 'company' : 'person';
  },
  { immediate: true },
);
watch(kind, () => (isEditing.value = false));

const saved = computed(() => store.details?.[kind.value] ?? null);
const lines = computed(() => {
  if (!saved.value) return null;
  const { user } = session;
  return buyerLines({ name: `${user?.firstName} ${user?.lastName}`, ...saved.value });
});
const removeCompany = () => removal.run(() => store.apply(billingApi.removeCompany()), t('billing.removed'));
</script>

<template>
  <LoadState v-if="!store.details" :failed="store.failed" @retry="store.load">
    <Skel v-for="row in 3" :key="row" height="44px" class="mb-3" />
  </LoadState>
  <div v-else class="flex flex-col gap-4">
    <SegmentedControl v-model="kind" :options="options" :label="$t('billing.invoiceAs')" class="self-start" />
    <template v-if="!isEditing">
      <p v-if="lines" class="text-sm" data-testid="billing-summary">
        <span v-for="(line, index) in lines" :key="index" class="block wrap-anywhere" :class="{ 'font-semibold': index === 0 }">{{ line }}</span>
      </p>
      <p v-else class="text-sm text-muted">{{ $t(`billing.needed.${kind}`) }}</p>
      <div class="flex flex-wrap gap-3">
        <v-btn variant="outlined" color="primary" @click="isEditing = true">{{ lines ? $t('common.edit') : $t('billing.add') }}</v-btn>
        <v-btn v-if="kind === 'company' && saved" variant="text" color="error" :loading="removal.pending.value" @click="removeCompany">
          {{ $t('billing.remove') }}
        </v-btn>
      </div>
    </template>
    <template v-else>
      <PersonForm v-if="kind === 'person'" :person="store.details.person" @saved="isEditing = false">
        <v-btn variant="text" @click="isEditing = false">{{ $t('common.cancel') }}</v-btn>
      </PersonForm>
      <CompanyForm v-else :company="store.details.company" @saved="isEditing = false">
        <v-btn variant="text" @click="isEditing = false">{{ $t('common.cancel') }}</v-btn>
      </CompanyForm>
    </template>
  </div>
</template>
