<script setup lang="ts">
import { issueInvoiceSchema, PDF_MAX_BYTES, type ClubInvoice, type ClubInvoicesResponse } from '@bookpadel/shared';
import { ref, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { clubInvoiceApi } from '@/api/billing.ts';
import { ApiError } from '@/api/client.ts';
import { useErrorText } from '@/composables/useErrorText.ts';
import { useForm } from '@/composables/useForm.ts';
import { useToastStore } from '@/stores/toast.ts';

// The number the club's own software gave, and the PDF from there.
const props = defineProps<{ invoice: ClubInvoice }>();
const emit = defineEmits<{ saved: [invoices: ClubInvoicesResponse]; failed: [] }>();
const toast = useToastStore();
const { t } = useI18n();
const { errorText } = useErrorText();
const input = useTemplateRef('input');
const file = ref<File>();

const { values, errors, formError, pending, onSubmit } = useForm(
  issueInvoiceSchema,
  { number: props.invoice.document?.number ?? '', version: props.invoice.version },
  async (changes) => {
    if (file.value && file.value.size > PDF_MAX_BYTES) throw new ApiError('pdf_too_large');
    try {
      let saved = await clubInvoiceApi.issue(props.invoice.id, changes);
      // The number is saved by now; a problem with the file can be repeated from the list.
      // One message says both, or "saved" would replace the error before anyone reads it.
      let fileError: string | undefined;
      if (file.value) {
        saved = await clubInvoiceApi.attach(props.invoice.id, file.value).catch((error: unknown) => {
          fileError = errorText(error);
          return saved;
        });
      }
      if (fileError) toast.show(t('clubInvoices.savedWithoutFile', { reason: fileError }), 'error');
      else toast.show(t('common.saved'));
      emit('saved', saved);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'invoice_changed') emit('failed');
      throw error;
    }
  },
);

function pick(event: Event) {
  const field = event.target as HTMLInputElement;
  file.value = field.files?.[0] ?? file.value;
  field.value = '';
}
</script>

<template>
  <form novalidate class="flex flex-col gap-2" @submit.prevent="onSubmit">
    <v-alert v-if="formError" type="error" role="alert">{{ formError }}</v-alert>
    <v-text-field v-model="values.number" :label="$t(`clubInvoices.number.${invoice.kind}`)" :error-messages="errors.number" />
    <input ref="input" type="file" accept="application/pdf" hidden @change="pick" />
    <div class="flex flex-wrap items-center gap-2">
      <v-btn type="submit" color="primary" :loading="pending">{{ $t(invoice.document ? 'common.save' : 'clubInvoices.issue') }}</v-btn>
      <v-btn variant="outlined" color="primary" :disabled="pending" @click="input?.click()">
        {{ $t(invoice.document?.hasFile ? 'clubInvoices.replaceFile' : 'clubInvoices.attach') }}
      </v-btn>
      <slot />
      <span v-if="file" class="text-sm wrap-anywhere">{{ file.name }}</span>
    </div>
  </form>
</template>
