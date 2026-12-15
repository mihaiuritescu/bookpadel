<script setup lang="ts">
import type { Match, PaymentOutcome } from '@bookpadel/shared';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { bookingApi } from '@/api/bookings.ts';
import { useAction } from '@/composables/useAction.ts';

// A court that is kept while its first payment is on the way.
const props = defineProps<{ match: Match; checking: boolean }>();
const emit = defineEmits<{ changed: [match: Match, payment: PaymentOutcome | null] }>();
const router = useRouter();
const { t } = useI18n();
const { pending, run, leaveTo } = useAction();

const now = ref(Date.now());
const left = computed(() => Math.max(0, Math.ceil((new Date(props.match.holdUntil ?? 0).getTime() - now.value) / 1000)));
const clock = computed(() => `${Math.floor(left.value / 60)}:${String(left.value % 60).padStart(2, '0')}`);

let busy = false;
/** When the time is up, to see what became of it. */
async function check() {
  if (busy) return;
  busy = true;
  const answer = await bookingApi.refreshPayment(props.match.id).catch(() => null);
  busy = false;
  if (answer && answer.booking.status !== 'pending') emit('changed', answer.booking, answer.payment);
}

let timer: ReturnType<typeof setInterval>;
onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now();
    const second = Math.floor(now.value / 1000);
    if (!props.checking && left.value === 0 && second % 5 === 0) void check();
  }, 1000);
});
onBeforeUnmount(() => clearInterval(timer));

async function toCheckout() {
  await run(async () => leaveTo(await bookingApi.checkout(props.match.id)), t('pay.checking'));
}
async function giveUp() {
  const { club, date } = props.match;
  if (await run(() => bookingApi.abandon(props.match.id), t('pay.gaveUp'))) {
    await router.replace({ name: 'club-page', params: { id: club.id }, query: { date } });
  }
}
</script>

<template>
  <section>
    <p v-if="checking" class="text-lg font-semibold" role="status">{{ $t('pay.checking') }}</p>
    <template v-else>
      <p class="text-lg font-semibold tabular-nums">{{ $t('pay.holding', { time: clock }) }}</p>
      <div class="mt-4 flex flex-wrap gap-2">
        <v-btn color="secondary" size="large" :loading="pending" :disabled="left === 0" @click="toCheckout">{{ $t('pay.toCheckout') }}</v-btn>
        <v-btn variant="text" size="large" :disabled="pending" @click="giveUp">{{ $t('pay.giveUp') }}</v-btn>
      </div>
    </template>
  </section>
</template>
