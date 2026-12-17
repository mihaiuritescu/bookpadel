<script setup lang="ts">
import { exportDataSchema } from '@bookpadel/shared';
import { useI18n } from 'vue-i18n';
import { accountApi } from '@/api/account.ts';
import PasswordField from '@/components/PasswordField.vue';
import { useForm } from '@/composables/useForm.ts';
import { useToastStore } from '@/stores/toast.ts';

const props = defineProps<{ email: string; isPlayer: boolean }>();
const toast = useToastStore();
const { t } = useI18n();

const form = useForm(exportDataSchema, { password: '' }, async ({ password }) => {
  await accountApi.prepareExport(password);
  form.reset();
  // A link and not a request: the file can be large, and the browser shows its progress.
  const link = document.createElement('a');
  link.href = accountApi.exportUrl;
  link.download = '';
  link.click();
  toast.show(t('dataExport.started'));
});
</script>

<template>
  <form novalidate class="max-w-lg" @submit.prevent="form.onSubmit">
    <p class="mb-4 text-muted">{{ $t(props.isPlayer ? 'dataExport.player' : 'dataExport.other') }}</p>
    <v-alert v-if="form.formError.value" type="error" role="alert" class="mb-4">{{ form.formError.value }}</v-alert>
    <input type="text" hidden autocomplete="username" :value="props.email" />
    <PasswordField v-model="form.values.password" :label="$t('dataExport.password')" :error="form.errors.value.password" />
    <div class="mt-5">
      <v-btn type="submit" color="primary" variant="outlined" :loading="form.pending.value">
        {{ $t('dataExport.button') }}
      </v-btn>
    </div>
  </form>
</template>
