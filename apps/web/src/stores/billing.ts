import type { BillingDetails, BillTo } from '@bookpadel/shared';
import { defineStore } from 'pinia';
import { computed, ref, shallowRef, watch } from 'vue';
import { billingApi } from '@/api/billing.ts';
import { useSessionStore } from './session.ts';

/** What the player wants on invoices. `undefined` while unknown. */
export const useBillingStore = defineStore('billing', () => {
  const details = shallowRef<BillingDetails>();
  const failed = ref(false);
  /** Who the next payment is for. */
  const billTo = ref<BillTo>('none');
  const session = useSessionStore();

  // Never show one player's address to the next one on the same device.
  watch(
    () => session.user?.id,
    () => {
      details.value = undefined;
      billTo.value = 'none';
    },
    { flush: 'sync' },
  );

  /** Whether everything is saved that this choice needs. */
  const has = (choice: BillTo) => choice === 'none' || !!details.value?.[choice];
  const isReady = computed(() => has(billTo.value));

  async function load() {
    failed.value = false;
    const userId = session.user?.id;
    try {
      const loaded = await billingApi.get();
      if (session.user?.id === userId) details.value = loaded;
    } catch {
      failed.value = true;
    }
  }

  /** Every API call answers with everything that is saved. */
  async function apply(request: Promise<BillingDetails>) {
    details.value = await request;
  }

  return { details, failed, billTo, isReady, has, load, apply };
});
