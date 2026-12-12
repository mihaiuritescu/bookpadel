<script setup lang="ts">
import type { Match } from '@bookpadel/shared';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { bookingApi } from '@/api/bookings.ts';
import { useAction } from '@/composables/useAction.ts';

// A court that is kept while its first payment is on the way.
const props = defineProps<{ match: Match }>();
const emit = defineEmits<{ changed: [match: Match] }>();
const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const { pending, run } = useAction();

const now = ref(Date.now());
const left = computed(() => Math.max(0, Math.ceil((new Date(props.match.holdUntil ?? 0).getTime() - now.value) / 1000)));
const clock = computed(() => `${Math.floor(left.value / 60)}:${String(left.value % 60).padStart(2, '0')}`);

/** Just came back from paying: the answer is a few seconds away at most. */
const isChecking = ref(route.query.paid === '1');
const CHECKS = 10;
let checks = 0;
async function check() {
  checks++;
  const match = await bookingApi.refreshPayment(props.match.id).catch(() => null);
  if (match && match.status !== 'pending') emit('changed', match);
  else if (checks >= CHECKS) isChecking.value = false;
}

let timer: ReturnType<typeof setInterval>;
onMounted(() => {
  if (isChecking.value) void check();
  timer = setInterval(() => {
    now.value = Date.now();
    const second = Math.floor(now.value / 1000);
    // Also when the time is up, to see what became of it.
    if ((isChecking.value && second % 2 === 0) || (left.value === 0 && second % 5 === 0)) void check();
  }, 1000);
});
onBeforeUnmount(() => clearInterval(timer));

async function toCheckout() {
  await run(async () => location.assign(await bookingApi.checkout(props.match.id)), t('pay.checking'));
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
    <p v-if="isChecking" class="text-lg font-semibold" role="status">{{ $t('pay.checking') }}</p>
    <template v-else>
      <p class="text-lg font-semibold tabular-nums">{{ $t('pay.holding', { time: clock }) }}</p>
      <div class="mt-4 flex flex-wrap gap-2">
        <v-btn color="secondary" size="large" :loading="pending" :disabled="left === 0" @click="toCheckout">{{ $t('pay.toCheckout') }}</v-btn>
        <v-btn variant="text" size="large" :disabled="pending" @click="giveUp">{{ $t('pay.giveUp') }}</v-btn>
      </div>
    </template>
  </section>
</template>
