<script setup lang="ts">
import { addDays, daysBetween, formatTime, RECEIPTS_MAX_DAYS, type ReceiptTotals } from '@bookpadel/shared';
import { computed, ref } from 'vue';
import { clubPaymentApi } from '@/api/bookings.ts';
import ListSkeleton from '@/components/ListSkeleton.vue';
import LoadState from '@/components/LoadState.vue';
import PageSection from '@/components/PageSection.vue';
import { useFormat } from '@/composables/useFormat.ts';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';
import { useToday } from '@/composables/useToday.ts';
import { usePersonName } from '@/composables/usePersonName.ts';

const props = defineProps<{ timezone: string }>();
const { price, day } = useFormat();

const today = useToday(props.timezone);
// This month so far: the period most clubs record.
const from = ref(`${today.value.slice(0, 8)}01`);
const to = ref(today.value);
const isValid = computed(
  () => /^\d{4}-\d{2}-\d{2}$/.test(from.value) && /^\d{4}-\d{2}-\d{2}$/.test(to.value) && from.value <= to.value && daysBetween(from.value, to.value) < RECEIPTS_MAX_DAYS,
);
const { data, failed, load } = useKeyedLoad(
  () => (isValid.value ? `${from.value}|${to.value}` : ''),
  (key) => (key ? clubPaymentApi.receipts({ from: from.value, to: to.value }) : Promise.resolve(null)),
);
const file = computed(() => clubPaymentApi.receiptsFile({ from: from.value, to: to.value }));

const KINDS = ['paid', 'paidWithInvoice', 'refunded', 'refundedWithInvoice'] as const;
/** Only what is there, refunds as money going out. */
const totalsOf = (totals: ReceiptTotals) =>
  KINDS.filter((kind) => totals[kind] > 0).map((kind) => ({ kind, amount: kind.startsWith('refunded') ? -totals[kind] : totals[kind] }));
const signed = (amount: number) => (amount < 0 ? `−${price(-amount)}` : price(amount));
const { nameOr } = usePersonName();
</script>

<template>
  <PageSection :title="$t('clubPayments.receipts.title')" :hint="$t('clubPayments.receipts.hint')">
    <div class="flex flex-wrap items-end gap-3">
      <label class="field">
        <span>{{ $t('clubPayments.receipts.from') }}</span>
        <input v-model="from" type="date" class="select" :max="to" />
      </label>
      <label class="field">
        <span>{{ $t('clubPayments.receipts.to') }}</span>
        <input v-model="to" type="date" class="select" :min="from" :max="addDays(from, RECEIPTS_MAX_DAYS - 1)" />
      </label>
      <v-btn variant="outlined" color="primary" :href="file" download :disabled="!isValid">{{ $t('clubPayments.receipts.download') }}</v-btn>
    </div>

    <p v-if="!isValid" class="mt-4 text-[rgb(var(--v-theme-error))]" role="alert">{{ $t('clubPayments.receipts.tooLong', { days: RECEIPTS_MAX_DAYS }) }}</p>
    <LoadState v-else-if="!data" :failed="failed" class="mt-5" @retry="load"><ListSkeleton :rows="3" /></LoadState>
    <p v-else-if="data.days.length === 0" class="mt-5 text-muted">{{ $t('clubPayments.receipts.empty') }}</p>
    <template v-else>
      <dl class="totals mt-5">
        <dt class="font-semibold">{{ $t('clubPayments.receipts.period') }}</dt>
        <dd v-for="total in totalsOf(data.totals)" :key="total.kind">{{ $t(`clubPayments.receipts.totals.${total.kind}`) }}: <strong>{{ signed(total.amount) }}</strong></dd>
      </dl>
      <section v-for="receiptDay in data.days" :key="receiptDay.date" class="day">
        <h3 class="first-letter:uppercase">{{ day(receiptDay.date) }}</h3>
        <p class="text-sm text-muted">
          <template v-for="(total, index) in totalsOf(receiptDay.totals)" :key="total.kind"><template v-if="index > 0"> · </template>{{ $t(`clubPayments.receipts.totals.${total.kind}`) }}: {{ signed(total.amount) }}</template>
        </p>
        <ul class="m-0 list-none p-0">
          <li v-for="(line, index) in receiptDay.lines" :key="index" class="line">
            <span class="w-12 shrink-0 text-muted">{{ line.time }}</span>
            <span class="min-w-0 grow">
              <strong class="block wrap-anywhere">{{ nameOr(line.payerName) }}</strong>
              <span class="block text-sm text-muted">
                {{ $t(`clubPayments.receipts.${line.kind}`) }} · {{ line.booking.courtName }}, {{ day(line.booking.date) }}, {{ formatTime(line.booking.start) }}
              </span>
              <span v-if="line.hasInvoiceRequest" class="block text-sm font-semibold">{{ $t('clubPayments.receipts.invoice') }}</span>
            </span>
            <strong class="shrink-0 whitespace-nowrap" :class="{ 'text-muted': line.kind === 'refund' }">
              {{ signed(line.kind === 'refund' ? -line.amount : line.amount) }}
            </strong>
          </li>
        </ul>
      </section>
    </template>
  </PageSection>
</template>

<style scoped>
.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-weight: 600;
}
.totals dd {
  margin: 0;
}
.day {
  margin-top: 24px;
}
.day h3 {
  font-size: 1rem;
  font-weight: 700;
}
.line {
  display: flex;
  gap: 12px;
  padding-block: 10px;
  border-bottom: 1px solid var(--color-line);
}
</style>
