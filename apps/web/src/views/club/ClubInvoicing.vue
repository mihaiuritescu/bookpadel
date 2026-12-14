<script setup lang="ts">
import type { ClubDetails } from '@bookpadel/shared';
import { clubInvoicingApi } from '@/api/billing.ts';
import InvoicingForm from '@/components/club/InvoicingForm.vue';
import LoadState from '@/components/LoadState.vue';
import PageSection from '@/components/PageSection.vue';
import Skel from '@/components/Skel.vue';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';

defineProps<{ club: ClubDetails }>();
const { data, failed, load, set } = useKeyedLoad(() => 'invoicing', () => clubInvoicingApi.get());
</script>

<template>
  <PageSection :title="$t('clubInvoicing.title')" :hint="$t('clubInvoicing.hint')">
    <p v-if="!data?.isActive" class="mb-6 max-w-xl font-medium">{{ $t('clubInvoicing.notYet') }}</p>
    <LoadState v-if="!data" :failed="failed" @retry="load">
      <div class="flex max-w-xl flex-col gap-3"><Skel v-for="row in 5" :key="row" height="56px" /></div>
    </LoadState>
    <InvoicingForm v-else :invoicing="data" @saved="set" />
  </PageSection>
</template>
