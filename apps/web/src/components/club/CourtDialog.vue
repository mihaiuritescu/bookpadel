<script setup lang="ts">
import { COURT_ENVIRONMENTS, COURT_TYPES, courtSchema, type Court, type CourtEnvironment, type CourtType } from '@bookpadel/shared';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { clubApi } from '@/api/clubs.ts';
import ChoiceCards from '@/components/ChoiceCards.vue';
import { useForm } from '@/composables/useForm.ts';
import { useClubStore } from '@/stores/club.ts';
import { useToastStore } from '@/stores/toast.ts';

const props = defineProps<{ court: Court | null; defaultName: string }>();
const emit = defineEmits<{ close: [] }>();
const store = useClubStore();
const toast = useToastStore();
const { t } = useI18n();

const types = computed(() =>
  COURT_TYPES.map((value) => ({ value, title: t(`court.type.${value}`), hint: t(`court.typeHint.${value}`) })),
);
const environments = computed(() =>
  COURT_ENVIRONMENTS.map((value) => ({ value, title: t(`court.environment.${value}`) })),
);

const { values, errors, formError, pending, onSubmit } = useForm(
  courtSchema,
  {
    name: props.court?.name ?? props.defaultName,
    type: (props.court?.type ?? 'double') as CourtType,
    environment: (props.court?.environment ?? 'indoor') as CourtEnvironment,
    isActive: props.court?.isActive ?? true,
  },
  async (input) => {
    await store.apply(props.court ? clubApi.saveCourt(props.court.id, input) : clubApi.addCourt(input));
    toast.show(t('club.courts.saved'));
    emit('close');
  },
);
</script>

<template>
  <v-card :title="$t(court ? 'club.courts.editTitle' : 'club.courts.addTitle')">
    <v-card-text>
      <form id="court-form" novalidate class="flex flex-col gap-5" @submit.prevent="onSubmit">
        <v-alert v-if="formError" type="error" role="alert">{{ formError }}</v-alert>
        <v-text-field v-model="values.name" :label="$t('club.courts.name')" autofocus hide-details="auto" :error-messages="errors.name" />
        <ChoiceCards v-model="values.type" :legend="$t('club.courts.type')" :options="types" />
        <ChoiceCards v-model="values.environment" :legend="$t('club.courts.environment')" :options="environments" />
        <v-switch
          v-model="values.isActive"
          :label="$t('club.courts.active')"
          :hint="$t('club.courts.activeHint')"
          persistent-hint
          color="primary"
        />
      </form>
    </v-card-text>
    <v-card-actions>
      <v-spacer />
      <v-btn variant="text" @click="$emit('close')">{{ $t('common.cancel') }}</v-btn>
      <v-btn type="submit" form="court-form" variant="flat" color="primary" :loading="pending">{{ $t('common.save') }}</v-btn>
    </v-card-actions>
  </v-card>
</template>
