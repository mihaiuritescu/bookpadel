import type { Match, PaymentOutcome } from '@bookpadel/shared';
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { bookingApi } from '@/api/bookings.ts';
import { useLive } from './useLive.ts';

/** The answer is usually a few seconds away at most. */
const CHECK_FOR_MS = 20_000;
const PAUSE_MS = 2000;

/**
 * Back from paying: asks how that payment ended until it is known. The address keeps
 * saying so until then, so reloading or news about the match asks again.
 */
export function usePaymentReturn(
  bookingId: () => string,
  show: (match: Match) => void,
  ended: (payment: PaymentOutcome | null) => void,
) {
  const route = useRoute();
  const router = useRouter();
  const isReturning = () => route.query.paid === '1';
  const checking = ref(isReturning());
  let busy = false;
  let gone = false;

  async function check(forMs: number) {
    if (busy || !isReturning()) return;
    busy = true;
    checking.value = true;
    const id = bookingId();
    const { payment } = route.query;
    const until = Date.now() + forMs;
    try {
      while (true) {
        const answer = await bookingApi.refreshPayment(id, typeof payment === 'string' ? payment : undefined).catch(() => null);
        if (gone || id !== bookingId()) return;
        if (answer) {
          show(answer.booking);
          if (answer.payment?.status !== 'pending') {
            ended(answer.payment);
            await router.replace({ query: {} });
            return;
          }
        }
        if (Date.now() >= until) return;
        await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
        if (gone) return;
      }
    } finally {
      busy = false;
      checking.value = false;
    }
  }

  onMounted(() => void check(CHECK_FOR_MS));
  useLive('match', (id) => {
    if (id === bookingId()) void check(0);
  });
  onBeforeUnmount(() => {
    gone = true;
  });

  return { checking };
}
