<script setup lang="ts">
import {
  AMENITIES,
  clubProfileSchema,
  COUNTIES,
  type Amenity,
  type ClubDetails,
  type ClubProfileInput,
  type County,
} from '@bookpadel/shared';
import { useForm } from '@/composables/useForm.ts';

const props = defineProps<{
  club: ClubDetails | null;
  submitLabel: string;
  save: (input: ClubProfileInput) => Promise<unknown>;
}>();

const counties = Object.entries(COUNTIES).map(([value, title]) => ({ value, title }));
const { club } = props;

const { values, errors, formError, pending, onSubmit } = useForm(
  clubProfileSchema,
  {
    name: club?.name ?? '',
    description: club?.description ?? '',
    county: (club?.county ?? null) as County | null,
    city: club?.city ?? '',
    address: club?.address ?? '',
    phone: club?.phone ?? '',
    website: club?.website ?? '',
    amenities: [...(club?.amenities ?? [])] as Amenity[],
  },
  (input) => props.save(input),
);
</script>

<template>
  <form novalidate class="flex max-w-xl flex-col gap-3" @submit.prevent="onSubmit">
    <v-alert v-if="formError" type="error" role="alert">{{ formError }}</v-alert>
    <v-text-field v-model="values.name" :label="$t('club.details.name')" autocomplete="organization" :error-messages="errors.name" />
    <div class="grid gap-3 sm:grid-cols-2">
      <v-autocomplete
        v-model="values.county"
        :items="counties"
        :label="$t('club.details.county')"
        :error-messages="errors.county"
      />
      <v-text-field v-model="values.city" :label="$t('club.details.city')" autocomplete="address-level2" :error-messages="errors.city" />
    </div>
    <v-text-field v-model="values.address" :label="$t('club.details.address')" autocomplete="street-address" :error-messages="errors.address" />
    <div class="grid gap-3 sm:grid-cols-2">
      <v-text-field v-model="values.phone" :label="$t('club.details.phone')" type="tel" autocomplete="tel" :error-messages="errors.phone" />
      <v-text-field v-model="values.website" :label="$t('club.details.website')" inputmode="url" autocomplete="url" :error-messages="errors.website" />
    </div>
    <v-textarea
      v-model="values.description"
      :label="$t('club.details.description')"
      rows="3"
      auto-grow
      :counter="2000"
      :error-messages="errors.description"
    />
    <fieldset>
      <legend class="mb-2 font-semibold">{{ $t('club.details.amenities') }}</legend>
      <div class="grid grid-cols-2">
        <v-checkbox
          v-for="amenity in AMENITIES"
          :key="amenity"
          v-model="values.amenities"
          :value="amenity"
          :label="$t(`amenities.${amenity}`)"
          color="primary"
          density="comfortable"
          hide-details
        />
      </div>
    </fieldset>
    <div class="mt-3 flex flex-wrap gap-3">
      <v-btn type="submit" color="primary" size="large" :loading="pending">{{ submitLabel }}</v-btn>
      <slot name="actions" :pending="pending" />
    </div>
  </form>
</template>
