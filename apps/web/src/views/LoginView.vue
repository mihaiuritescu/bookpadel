<script setup lang="ts">
import { loginSchema } from '@bookpadel/shared';
import { useRoute, useRouter } from 'vue-router';
import AuthPage from '@/components/AuthPage.vue';
import PrivacyContact from '@/components/PrivacyContact.vue';
import PasswordField from '@/components/PasswordField.vue';
import { useForm } from '@/composables/useForm.ts';
import { useSessionStore } from '@/stores/session.ts';

const session = useSessionStore();
const route = useRoute();
const router = useRouter();

const { values, errors, formError, failureCode, pending, onSubmit } = useForm(
  loginSchema,
  { email: '', password: '' },
  async (input) => {
    await session.login(input);
    const { redirect } = route.query;
    // Only a path on this site: "//host" or "/\host" would be read as another website.
    const isOwnPath = typeof redirect === 'string' && /^\/(?![/\\])/.test(redirect);
    await router.push(isOwnPath ? redirect : { name: 'home' });
  },
);
</script>

<template>
  <AuthPage :title="$t('login.title')">
    <form novalidate class="flex flex-col gap-3" @submit.prevent="onSubmit">
      <v-alert v-if="formError" type="error" role="alert">{{ formError }}</v-alert>
      <PrivacyContact v-if="failureCode === 'account_suspended'" about="suspended" class="mb-2 text-sm" />
      <v-text-field
        v-model="values.email"
        :label="$t('fields.email')"
        type="email"
        autocomplete="username"
        :error-messages="errors.email"
      />
      <PasswordField v-model="values.password" :label="$t('fields.password')" :error="errors.password" />
      <v-btn type="submit" color="primary" size="large" block :loading="pending">{{ $t('login.submit') }}</v-btn>
    </form>
    <p class="mt-6">
      <RouterLink :to="{ name: 'forgot-password' }" class="link">{{ $t('login.forgot') }}</RouterLink>
    </p>
    <p class="mt-3">
      {{ $t('login.noAccount') }}
      <RouterLink :to="{ name: 'register' }" class="link">{{ $t('nav.register') }}</RouterLink>
    </p>
  </AuthPage>
</template>
