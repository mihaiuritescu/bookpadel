<script setup lang="ts">
import { COUNTIES, SECTORS, type County } from '@bookpadel/shared';
import { watch } from 'vue';

// Part of a larger form: changes the values it is given.
const props = defineProps<{
  values: { county: County | null; city: string; address: string | null };
  errors: Record<string, string>;
  isStreetOptional?: boolean;
}>();
const counties = Object.entries(COUNTIES).map(([value, title]) => ({ value, title }));

// Bucharest has sectors instead of a city name, so what was there no longer fits.
watch(
  () => props.values.county,
  (county) => {
    if ((county === 'B') !== SECTORS.includes(props.values.city)) props.values.city = '';
  },
);
</script>

<template>
  <div class="grid gap-3 sm:grid-cols-2">
    <v-autocomplete v-model="values.county" :items="counties" :label="$t('club.details.county')" :error-messages="errors.county" />
    <v-select v-if="values.county === 'B'" v-model="values.city" :items="SECTORS" :label="$t('billing.sector')" :error-messages="errors.city" />
    <v-text-field v-else v-model="values.city" :label="$t('club.details.city')" autocomplete="address-level2" :error-messages="errors.city" />
  </div>
  <v-text-field v-model="values.address" :label="$t(isStreetOptional ? 'billing.addressOptional' : 'billing.address')" autocomplete="street-address" :error-messages="errors.address" />
</template>
