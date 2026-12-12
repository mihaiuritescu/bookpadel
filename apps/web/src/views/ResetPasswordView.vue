<script setup lang="ts">
import { resetPasswordSchema } from '@bookpadel/shared';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { accountApi } from '@/api/account.ts';
import AccountEmail from '@/components/AccountEmail.vue';
import AuthPage from '@/components/AuthPage.vue';
import PasswordField from '@/components/PasswordField.vue';
import { useEmailLink } from '@/composables/useEmailLink.ts';
import { useForm } from '@/composables/useForm.ts';
import { useSessionStore } from '@/stores/session.ts';
import { useToastStore } from '@/stores/toast.ts';

const { token, email } = useEmailLink();
const router = useRouter();
const session = useSessionStore();
const toast = useToastStore();
const { t } = useI18n();

const { values, errors, formError, pending, onSubmit } = useForm(
  resetPasswordSchema.pick({ password: true }),
  { password: '' },
  async ({ password }) => {
    await accountApi.resetPassword(token!, password);
    await session.refresh();
    await router.push({ name: 'login' });
    toast.show(t('reset.done'));
  },
);
</script>

<template>
  <AuthPage :title="$t('reset.title')" :lead="token ? $t('reset.lead') : undefined">
    <form v-if="token" novalidate class="flex flex-col gap-3" @submit.prevent="onSubmit">
      <v-alert v-if="formError" type="error" role="alert">{{ formError }}</v-alert>
      <AccountEmail :email="email" />
      <PasswordField v-model="values.password" :label="$t('fields.newPassword')" :error="errors.password" is-new />
      <v-btn type="submit" color="primary" size="large" block class="mt-2" :loading="pending">
        {{ $t('reset.submit') }}
      </v-btn>
    </form>
    <v-alert v-else type="error">{{ $t('reset.missingToken') }}</v-alert>
    <p v-if="!token || formError" class="mt-6">
      <RouterLink :to="{ name: 'forgot-password' }" class="link">{{ $t('reset.requestAnother') }}</RouterLink>
    </p>
  </AuthPage>
</template>
