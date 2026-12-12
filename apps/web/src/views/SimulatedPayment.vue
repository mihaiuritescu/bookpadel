<script setup lang="ts">
import { SIMULATED_CARDS, type SimulatedCard } from '@bookpadel/shared';
import { ref } from 'vue';
import { simulatedPaymentApi } from '@/api/bookings.ts';
import AuthPage from '@/components/AuthPage.vue';
import Skel from '@/components/Skel.vue';
import { useErrorText } from '@/composables/useErrorText.ts';
import { useFormat } from '@/composables/useFormat.ts';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';

// Stands in for the payment provider's own page, so it has no card fields on purpose.
const props = defineProps<{ id: string }>();
const { price } = useFormat();
const { errorText } = useErrorText();
const { data: checkout, failed } = useKeyedLoad(() => props.id, simulatedPaymentApi.get);

const card = ref<SimulatedCard>('works');
const pending = ref(false);
const error = ref<unknown>(null);
async function pay(successUrl: string) {
  pending.value = true;
  error.value = null;
  try {
    await simulatedPaymentApi.pay(props.id, card.value);
    location.assign(successUrl);
  } catch (reason) {
    error.value = reason;
    pending.value = false;
  }
}
</script>

<template>
  <AuthPage v-if="failed" :title="$t('simulated.gone')" :lead="$t('simulated.goneText')">
    <v-btn :to="{ name: 'bookings' }" color="primary" size="large">{{ $t('bookings.back') }}</v-btn>
  </AuthPage>
  <AuthPage v-else :title="$t('simulated.title')" :lead="$t('simulated.lead')">
    <p class="text-lg"><template v-if="checkout">{{ checkout.description }}</template><Skel v-else width="80%" /></p>
    <p class="amount"><template v-if="checkout">{{ price(checkout.amount) }}</template><Skel v-else width="4em" /></p>
    <v-alert v-if="error" type="error" role="alert" class="mt-4">{{ errorText(error) }}</v-alert>
    <fieldset class="mt-6">
      <legend class="mb-2 font-semibold">{{ $t('simulated.card') }}</legend>
      <div class="flex flex-col gap-2">
        <label v-for="option in SIMULATED_CARDS" :key="option" class="choice">
          <input v-model="card" type="radio" name="card" :value="option" class="visually-hidden" />
          <strong>{{ $t(`simulated.${option}`) }}</strong>
        </label>
      </div>
    </fieldset>
    <v-btn color="primary" size="large" block class="mt-6" :loading="pending" :disabled="!checkout" @click="pay(checkout!.successUrl)">
      {{ $t('simulated.pay', { amount: checkout ? price(checkout.amount) : '' }) }}
    </v-btn>
    <p class="mt-5"><a v-if="checkout" :href="checkout.cancelUrl" class="link">{{ $t('simulated.back') }}</a></p>
  </AuthPage>
</template>

<style scoped>
.amount {
  color: var(--color-court-deep);
  font-size: 2.25rem;
  font-stretch: 116%;
  font-weight: 800;
}
</style>
