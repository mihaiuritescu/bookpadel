<script setup lang="ts">
import { REPORT_REASONS, reportSchema, type ReportReason } from '@bookpadel/shared';
import { useI18n } from 'vue-i18n';
import { playerApi } from '@/api/social.ts';
import { useForm } from '@/composables/useForm.ts';
import { useToastStore } from '@/stores/toast.ts';

const props = defineProps<{ playerId: string }>();
const emit = defineEmits<{ close: [] }>();
const toast = useToastStore();
const { t } = useI18n();

const { values, errors, formError, pending, onSubmit } = useForm(
  reportSchema,
  { reason: null as ReportReason | null, details: '' },
  async (input) => {
    await playerApi.report(props.playerId, input);
    toast.show(t('player.reported'));
    emit('close');
  },
);
</script>

<template>
  <v-card :title="$t('player.reportTitle')">
    <v-card-text>
      <p class="mb-4">{{ $t('player.reportText') }}</p>
      <form id="report-form" novalidate @submit.prevent="onSubmit">
        <v-alert v-if="formError" type="error" role="alert" class="mb-4">{{ formError }}</v-alert>
        <v-radio-group v-model="values.reason" :label="$t('player.reason')" :error-messages="errors.reason" color="primary">
          <v-radio v-for="reason in REPORT_REASONS" :key="reason" :value="reason" :label="$t(`player.reasons.${reason}`)" />
        </v-radio-group>
        <v-textarea v-model="values.details" :label="$t('player.details')" rows="3" :counter="1000" :error-messages="errors.details" />
      </form>
    </v-card-text>
    <v-card-actions>
      <v-spacer />
      <v-btn variant="text" @click="$emit('close')">{{ $t('common.cancel') }}</v-btn>
      <v-btn type="submit" form="report-form" variant="flat" color="error" :loading="pending">{{ $t('player.sendReport') }}</v-btn>
    </v-card-actions>
  </v-card>
</template>
