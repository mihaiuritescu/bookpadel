<script setup lang="ts">
import type { Match } from '@bookpadel/shared';
import { useI18n } from 'vue-i18n';
import { bookingApi } from '@/api/bookings.ts';
import BillingChoice from '@/components/billing/BillingChoice.vue';
import { useAction } from '@/composables/useAction.ts';
import { useFormat } from '@/composables/useFormat.ts';
import { useBillingStore } from '@/stores/billing.ts';

const props = defineProps<{ match: Match; checking: boolean }>();
const { t } = useI18n();
const { price, moment } = useFormat();
const { pending, run, leaveTo } = useAction();
const billing = useBillingStore();

const payRest = () => run(async () => leaveTo(await bookingApi.pay(props.match.id, 'rest', billing.billTo)), t('pay.checking'));
const due = () => moment(props.match.payment.dueAt!, props.match.club.timezone);
</script>

<template>
  <div>
    <span v-if="match.price === null" class="text-muted">{{ $t('pay.notKept') }}</span>
    <template v-else-if="match.status === 'pending' || match.status === 'expired'">{{ price(match.price ?? 0) }}</template>
    <template v-else-if="match.payment.mode === 'club'">
      {{ price(match.price ?? 0) }}, {{ $t('pay.atClub') }}<br />
      <span class="text-muted">{{ $t('match.perPlayer', { price: price((match.price ?? 0) / match.capacity) }) }}</span>
    </template>
    <template v-else-if="match.payment.mode === 'full'">{{ price(match.price ?? 0) }}, {{ $t('pay.paidFull') }}</template>
    <template v-else-if="match.myStatus !== 'joined'">
      {{ price(match.price ?? 0) }}<br />
      <span class="text-muted">{{ $t('pay.split') }}: {{ price(Math.floor((match.price ?? 0) / match.capacity)) }}</span>
    </template>
    <template v-else-if="match.status === 'confirmed'">
      {{ $t('pay.progress', { paid: price(match.payment.paid), total: price(match.price ?? 0) }) }}
      <div class="bar" aria-hidden="true"><span :style="{ width: `${(match.payment.paid / (match.price || 1)) * 100}%` }" /></div>
      <p v-if="match.payment.outstanding === 0" class="text-muted">{{ $t('pay.settled') }}</p>
      <p v-else-if="match.payment.state === 'open'" class="text-muted">
        {{ match.isOrganiser ? $t('pay.restFromCard', { rest: price(match.payment.outstanding), due: due() }) : $t('pay.until', { due: due() }) }}
      </p>
      <template v-if="!checking && match.payment.state === 'open' && match.payment.rest > 0">
        <BillingChoice v-model="billing.billTo" class="mt-4 max-w-md" />
        <v-btn variant="outlined" color="primary" class="mt-3" :loading="pending" :disabled="!billing.isReady" @click="payRest">
          {{ $t('pay.payRest') }} · {{ price(match.payment.rest) }}
        </v-btn>
      </template>
    </template>
    <template v-else>{{ price(match.price ?? 0) }}</template>
    <p v-if="match.payment.refunded > 0 && match.status === 'cancelled'" class="text-muted">{{ $t('pay.refunded', { amount: price(match.payment.refunded) }) }}</p>
    <p v-if="match.payment.refundFailed > 0 && match.status === 'cancelled'">{{ $t('pay.refundFailed', { amount: price(match.payment.refundFailed) }) }}</p>
  </div>
</template>

<style scoped>
.bar {
  overflow: hidden;
  height: 8px;
  margin-block: 8px;
  border-radius: var(--radius-xs);
  background: var(--c-line);
}
.bar span {
  display: block;
  height: 100%;
  background: var(--c-brand);
}
</style>
