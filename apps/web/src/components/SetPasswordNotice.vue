<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { accountApi } from '@/api/account.ts';
import { useErrorText } from '@/composables/useErrorText.ts';
import { useToastStore } from '@/stores/toast.ts';

// For an account made with Google, which has no password: what asks for one cannot be used until
// one is set, and that is done from an emailed link, the same one as for a forgotten password.
const props = defineProps<{ email: string }>();
const { t } = useI18n();
const toast = useToastStore();
const { errorText } = useErrorText();
const pending = ref(false);
const sent = ref(false);

async function send() {
  pending.value = true;
  try {
    await accountApi.forgotPassword(props.email);
    sent.value = true;
    toast.show(t('google.linkSent'));
  } catch (error) {
    toast.show(errorText(error), 'error');
  } finally {
    pending.value = false;
  }
}
</script>

<template>
  <div class="notice">
    <p>{{ $t('google.noPassword') }}</p>
    <v-btn class="mt-3" variant="outlined" :loading="pending" :disabled="sent" @click="send">
      {{ sent ? $t('google.linkSent') : $t('google.setPassword') }}
    </v-btn>
  </div>
</template>

<style scoped>
.notice {
  padding: 16px;
  border-radius: var(--radius-md);
  background: var(--c-surface-variant);
}
</style>
