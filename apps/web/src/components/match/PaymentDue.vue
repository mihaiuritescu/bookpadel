<script setup lang="ts">
import type { Match } from '@bookpadel/shared';
import { useI18n } from 'vue-i18n';
import { bookingApi } from '@/api/bookings.ts';
import { useAction } from '@/composables/useAction.ts';
import { useFormat } from '@/composables/useFormat.ts';

// Something this person should pay now.
const props = defineProps<{ match: Match }>();
const { t } = useI18n();
const { price, moment } = useFormat();
const { pending, run } = useAction();

const pay = (what: 'share' | 'rest') =>
  run(async () => location.assign(await bookingApi.pay(props.match.id, what)), t('pay.checking'));
</script>

<template>
  <section v-if="match.payment.state === 'overdue'">
    <p class="text-lg font-semibold">{{ $t('pay.overdueTitle', { amount: price(match.payment.rest) }) }}</p>
    <p class="mt-1">{{ $t('pay.overdueText') }}</p>
    <v-btn color="error" size="large" class="mt-3" :loading="pending" @click="pay('rest')">{{ $t('pay.payShare', { amount: price(match.payment.rest) }) }}</v-btn>
  </section>
  <section v-else>
    <p class="text-lg font-semibold">{{ $t('pay.myShare', { amount: price(match.payment.myShare) }) }}</p>
    <p class="mt-1 text-muted">{{ $t('pay.myShareText', { due: moment(match.payment.dueAt!, match.club.timezone) }) }}</p>
    <v-btn color="secondary" size="large" class="mt-3" :loading="pending" @click="pay('share')">{{ $t('pay.payShare', { amount: price(match.payment.myShare) }) }}</v-btn>
  </section>
</template>
