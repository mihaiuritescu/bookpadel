<script setup lang="ts">
import type { ClubDetails } from '@bookpadel/shared';
import { formatTime } from '@bookpadel/shared';
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { clubPaymentApi } from '@/api/bookings.ts';
import CashRegisterReceipts from '@/components/club/CashRegisterReceipts.vue';
import ListSkeleton from '@/components/ListSkeleton.vue';
import LoadState from '@/components/LoadState.vue';
import PageSection from '@/components/PageSection.vue';
import Skel from '@/components/Skel.vue';
import { useAction } from '@/composables/useAction.ts';
import { useFormat } from '@/composables/useFormat.ts';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';
import { usePersonName } from '@/composables/usePersonName.ts';

defineProps<{ club: ClubDetails }>();
const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const { price, day, date } = useFormat();
const { pending, run, leaveTo } = useAction();
// Coming back from the registration, the answer is at the provider.
const isReturning = route.query.returned === '1';
const { data, failed, load, set } = useKeyedLoad(() => 'payments', () => (isReturning ? clubPaymentApi.refresh() : clubPaymentApi.get()));
onMounted(() => {
  if (isReturning) void router.replace({ query: {} });
});

const connect = () => run(async () => leaveTo(await clubPaymentApi.connect()), t('common.loading'));

const saving = useAction();
const payAtClub = ref<boolean>();
/** The switch moves at once, and back if it could not be saved. */
async function savePayAtClub(value: unknown) {
  payAtClub.value = value === true;
  await saving.run(async () => set(await clubPaymentApi.setPayAtClub(value === true)), t('common.saved'));
  payAtClub.value = undefined;
}
const { nameOr } = usePersonName();
</script>

<template>
  <div>
    <PageSection :title="$t('clubPayments.online')" :hint="$t('clubPayments.onlineHint')">
      <LoadState v-if="!data" :failed="failed" @retry="load">
        <p><Skel width="70%" /></p>
        <Skel width="180px" height="44px" class="mt-4" />
      </LoadState>
      <template v-else>
        <p v-if="data.provider === 'off'">{{ $t('clubPayments.off') }}</p>
        <template v-else>
          <p class="text-lg font-semibold">
            {{ data.canCharge ? $t('clubPayments.ready') : data.isConnected ? $t('clubPayments.unfinished') : $t('clubPayments.notConnected') }}
          </p>
          <p v-if="data.provider === 'simulated'" class="mt-2 text-muted">{{ $t('clubPayments.simulated') }}</p>
          <v-btn v-if="!data.canCharge" color="primary" size="large" class="mt-4" :loading="pending" @click="connect">
            {{ $t(data.provider === 'simulated' ? 'clubPayments.simulatedConnect' : data.isConnected ? 'clubPayments.continue' : 'clubPayments.connect') }}
          </v-btn>
          <p v-else-if="data.provider === 'stripe'" class="mt-3">
            <a href="https://dashboard.stripe.com" target="_blank" rel="noopener noreferrer" class="link">{{ $t('clubPayments.dashboard') }}</a>
          </p>
        </template>
      </template>
    </PageSection>

    <PageSection :title="$t('clubPayments.atClub')">
      <v-switch
        :model-value="payAtClub ?? data?.payAtClub ?? true"
        :label="$t('clubPayments.atClubLabel')"
        :hint="$t(data && !data.canCharge ? 'clubPayments.atClubNeeded' : 'clubPayments.atClubHint')"
        :disabled="!data || !data.canCharge"
        persistent-hint
        color="primary"
        @update:model-value="savePayAtClub"
      />
    </PageSection>

    <PageSection :title="$t('clubPayments.list')">
      <LoadState v-if="!data" :failed="failed" @retry="load"><ListSkeleton :rows="4" /></LoadState>
      <p v-else-if="data.payments.length === 0" class="text-muted">{{ $t('clubPayments.empty') }}</p>
      <ul v-else class="m-0 list-none p-0">
        <li v-for="payment in data.payments" :key="payment.id" class="payment">
          <span class="min-w-0 grow">
            <strong class="block wrap-anywhere">{{ nameOr(payment.payerName) }}</strong>
            <span class="block text-muted">{{ $t(`clubPayments.kinds.${payment.kind}`) }} · {{ payment.booking.courtName }}, {{ day(payment.booking.date) }}, {{ formatTime(payment.booking.start) }}</span>
            <span v-if="payment.status === 'failed'" class="error">{{ $t('clubPayments.failed') }}</span>
            <span v-if="payment.refundFailed" class="error">{{ $t('clubPayments.refundFailed') }}</span>
          </span>
          <span class="shrink-0 text-right">
            <strong class="block whitespace-nowrap" :class="{ 'line-through': payment.status === 'failed' || payment.refunded === payment.amount }">{{ price(payment.amount) }}</strong>
            <span v-if="payment.refunded > 0" class="block text-sm whitespace-nowrap text-muted">{{ $t('clubPayments.refunded', { amount: price(payment.refunded) }) }}</span>
            <span class="block text-sm whitespace-nowrap text-muted">{{ date(payment.createdAt) }}</span>
          </span>
        </li>
      </ul>
    </PageSection>

    <CashRegisterReceipts v-if="data && data.provider !== 'off'" :timezone="club.timezone" />
  </div>
</template>

<style scoped>
.payment {
  display: flex;
  gap: 16px;
  padding-block: 12px;
  border-bottom: 1px solid var(--color-line);
}
.payment:first-child {
  padding-top: 0;
}
.error {
  display: block;
  color: rgb(var(--v-theme-error));
  font-weight: 600;
}
</style>
