<script setup lang="ts">
import { forgotPasswordSchema } from '@bookpadel/shared';
import { ref } from 'vue';
import { accountApi } from '@/api/account.ts';
import AuthPage from '@/components/AuthPage.vue';
import { useForm } from '@/composables/useForm.ts';

const sentTo = ref('');
const { values, errors, formError, pending, onSubmit } = useForm(
  forgotPasswordSchema,
  { email: '' },
  async ({ email }) => {
    await accountApi.forgotPassword(email);
    sentTo.value = email;
  },
);
</script>

<template>
  <AuthPage v-if="sentTo" :title="$t('forgot.sentTitle')" :lead="$t('forgot.sentText', { email: sentTo })">
    <RouterLink :to="{ name: 'login' }" class="link">{{ $t('forgot.back') }}</RouterLink>
  </AuthPage>
  <AuthPage v-else :title="$t('forgot.title')" :lead="$t('forgot.lead')">
    <form novalidate class="flex flex-col gap-3" @submit.prevent="onSubmit">
      <v-alert v-if="formError" type="error" role="alert">{{ formError }}</v-alert>
      <v-text-field
        v-model="values.email"
        :label="$t('fields.email')"
        type="email"
        autocomplete="username"
        :error-messages="errors.email"
      />
      <v-btn type="submit" color="primary" size="large" block :loading="pending">{{ $t('forgot.submit') }}</v-btn>
    </form>
    <p class="mt-6">
      <RouterLink :to="{ name: 'login' }" class="link">{{ $t('forgot.back') }}</RouterLink>
    </p>
  </AuthPage>
</template>
