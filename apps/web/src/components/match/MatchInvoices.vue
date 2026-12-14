<script setup lang="ts">
import type { BillTo, Match, PlayerInvoice } from '@bookpadel/shared';
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { invoiceApi } from '@/api/billing.ts';
import BillingChoice from '@/components/billing/BillingChoice.vue';
import LoadState from '@/components/LoadState.vue';
import Skel from '@/components/Skel.vue';
import { useAction } from '@/composables/useAction.ts';
import { useFormat } from '@/composables/useFormat.ts';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';
import { useLive } from '@/composables/useLive.ts';
import { useBillingStore } from '@/stores/billing.ts';

// My own payments for this match, and what became of their invoices.
const props = defineProps<{ match: Match }>();
const { t } = useI18n();
const { price } = useFormat();
const { pending, run } = useAction();
const billing = useBillingStore();
const { data: invoices, failed, load, set } = useKeyedLoad(() => props.match.id, invoiceApi.ofBooking);
// Something was paid or returned, or the club made the invoice.
watch(() => [props.match.payment.paid, props.match.payment.refunded], load);
useLive('notification', () => void load());
useLive('match', (id) => {
  if (id === props.match.id) void load();
});

const asking = ref<string | null>(null);
const billTo = ref<BillTo>('person');
function open(invoice: PlayerInvoice) {
  billTo.value = invoice.buyer?.type ?? 'person';
  asking.value = invoice.paymentId;
}
async function ask(paymentId: string, choice: BillTo) {
  const done = await run(
    async () => set(await invoiceApi.ask(paymentId, choice)),
    t(choice === 'none' ? 'billing.withdrawn' : 'billing.asked'),
  );
  asking.value = null;
  // The club was faster.
  if (!done) await load();
}
</script>

<template>
  <LoadState v-if="!invoices" :failed="failed" @retry="load"><Skel width="10em" /><br /><Skel width="7em" height="44px" /></LoadState>
  <p v-else-if="invoices.length === 0" class="text-muted">{{ $t('billing.nothingPaid') }}</p>
  <div v-else class="flex flex-col gap-4">
    <div v-for="invoice in invoices" :key="invoice.paymentId">
      <p v-for="document in invoice.documents" :key="document.id">
        {{ $t(`billing.kinds.${document.kind}`, { number: document.number }) }}<br />
        <a v-if="document.hasFile" :href="invoiceApi.fileUrl(document.id)" download class="link">{{ $t('billing.download') }}</a>
        <span v-else class="text-muted">{{ $t('billing.noFile', { phone: match.club.phone }) }}</span>
      </p>
      <template v-if="invoice.documents.length === 0">
        <div v-if="asking === invoice.paymentId">
          <BillingChoice v-model="billTo" :options="['person', 'company']" is-title-hidden />
          <div class="mt-3 flex flex-wrap gap-2">
            <v-btn color="primary" :loading="pending" :disabled="!billing.has(billTo)" @click="ask(invoice.paymentId, billTo)">{{ $t('billing.ask') }}</v-btn>
            <v-btn variant="text" :disabled="pending" @click="asking = null">{{ $t('common.cancel') }}</v-btn>
          </div>
        </div>
        <template v-else-if="invoice.buyer && invoice.amount > 0">
          <p>{{ $t('billing.requested', { amount: price(invoice.amount), buyer: invoice.buyer.name }) }}</p>
          <div class="mt-1 flex flex-wrap gap-x-4">
            <button type="button" class="link" @click="open(invoice)">{{ $t('billing.change') }}</button>
            <button type="button" class="link" :disabled="pending" @click="ask(invoice.paymentId, 'none')">{{ $t('billing.withdraw') }}</button>
          </div>
        </template>
        <template v-else-if="invoice.canAsk">
          <p>{{ $t('billing.none', { amount: price(invoice.amount) }) }}</p>
          <v-btn variant="outlined" color="primary" class="mt-2" @click="open(invoice)">{{ $t('billing.ask') }}</v-btn>
        </template>
        <p v-else class="text-muted">{{ $t(invoice.amount > 0 ? 'billing.tooLate' : 'billing.returned') }}</p>
      </template>
    </div>
  </div>
</template>
