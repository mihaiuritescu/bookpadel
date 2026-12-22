<script setup lang="ts">
import { formatTime, type ClubDetails, type ClubInvoice, type ClubInvoicesResponse } from '@bookpadel/shared';
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { clubInvoiceApi } from '@/api/billing.ts';
import { buyerLines } from '@/components/billing/buyer-lines.ts';
import InvoiceEditor from '@/components/club/InvoiceEditor.vue';
import ListSkeleton from '@/components/ListSkeleton.vue';
import LoadState from '@/components/LoadState.vue';
import PageSection from '@/components/PageSection.vue';
import { useAction } from '@/composables/useAction.ts';
import { useFormat } from '@/composables/useFormat.ts';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';

// Players ask for invoices; the club makes them in its own software and says so here.
defineProps<{ club: ClubDetails }>();
const { t } = useI18n();
const { price, day, date, playing } = useFormat();
const { run } = useAction();
const { data, failed, load, set } = useKeyedLoad(() => 'invoices', () => clubInvoiceApi.list());

const editing = ref<string | null>(null);
function saved(invoices: ClubInvoicesResponse) {
  editing.value = null;
  set(invoices);
}

const sold = ({ booking }: ClubInvoice) =>
  t('clubInvoices.sold', { court: booking.courtName, day: day(booking.date), time: playing(booking.start, booking.duration) });
const copy = (invoice: ClubInvoice) =>
  run(
    () => navigator.clipboard.writeText([...buyerLines(invoice.buyer), sold(invoice), price(invoice.amount)].join('\n')),
    t('clubInvoices.copied'),
  );
</script>

<template>
  <div>
    <PageSection :title="$t('clubInvoices.todo')" :hint="$t('clubInvoices.todoHint')">
      <LoadState v-if="!data" :failed="failed" @retry="load"><ListSkeleton :rows="3" /></LoadState>
      <p v-else-if="data.todo.length === 0" class="text-muted">{{ $t('clubInvoices.nothing') }}</p>
      <ul v-else class="m-0 flex list-none flex-col gap-4 p-0">
        <li v-for="invoice in data.todo" :key="`${invoice.id}-${invoice.version}`" class="card">
          <div class="min-w-0">
            <h3 class="font-semibold">{{ $t(`clubInvoices.kinds.${invoice.kind}`) }} · {{ price(invoice.amount) }}</h3>
            <p v-if="invoice.invoiceNumber">{{ $t('clubInvoices.correction', { number: invoice.invoiceNumber }) }}</p>
            <p class="mt-2">
              <span v-for="(line, index) in buyerLines(invoice.buyer)" :key="index" class="block wrap-anywhere" :class="{ 'font-semibold': index === 0 }">{{ line }}</span>
            </p>
            <p class="mt-2 text-muted">
              {{ sold(invoice) }}<br />
              {{ $t(`clubInvoices.when.${invoice.kind}`, { date: date(invoice.paidAt) }) }}
            </p>
            <button type="button" class="link mt-2" @click="copy(invoice)">{{ $t('clubInvoices.copy') }}</button>
          </div>
          <InvoiceEditor :invoice="invoice" @saved="saved" @failed="load" />
        </li>
      </ul>
    </PageSection>

    <PageSection v-if="data && data.done.length > 0" :title="$t('clubInvoices.done')">
      <ul class="m-0 list-none p-0">
        <li v-for="invoice in data.done" :key="invoice.id" class="done">
          <div class="flex flex-wrap justify-between gap-x-4">
            <span class="min-w-0">
              <strong class="block wrap-anywhere">{{ invoice.document!.number }} · {{ invoice.buyer.name }}</strong>
              <span class="block text-muted">{{ $t(`clubInvoices.kinds.${invoice.kind}`) }} · {{ invoice.booking.courtName }}, {{ day(invoice.booking.date) }}, {{ formatTime(invoice.booking.start) }}</span>
            </span>
            <strong class="whitespace-nowrap">{{ price(invoice.amount) }}</strong>
          </div>
          <InvoiceEditor v-if="editing === invoice.id" :invoice="invoice" class="mt-3 max-w-md" @saved="saved">
            <v-btn variant="text" @click="editing = null">{{ $t('common.cancel') }}</v-btn>
          </InvoiceEditor>
          <div v-else class="mt-1 flex flex-wrap gap-x-4">
            <a v-if="invoice.document!.hasFile" :href="clubInvoiceApi.fileUrl(invoice.id)" download class="link">{{ $t('billing.download') }}</a>
            <button type="button" class="link" @click="editing = invoice.id">{{ $t('clubInvoices.edit') }}</button>
          </div>
        </li>
      </ul>
    </PageSection>
  </div>
</template>

<style scoped>
.card {
  display: grid;
  align-items: start;
  gap: 20px 32px;
  padding: 20px;
  border-radius: var(--radius-lg);
  background: var(--c-surface-variant);
}
@media (min-width: 700px) {
  .card {
    grid-template-columns: 1fr 1fr;
  }
}
.done {
  padding: 14px 0;
  border-bottom: 1px solid var(--c-line);
}
.done:last-child {
  border-bottom: 0;
}
</style>
