<script setup lang="ts">
import { loginSchema } from '@bookpadel/shared';
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AuthPage from '@/components/AuthPage.vue';
import GoogleButton from '@/components/GoogleButton.vue';
import PrivacyContact from '@/components/PrivacyContact.vue';
import PasswordField from '@/components/PasswordField.vue';
import { useForm } from '@/composables/useForm.ts';
import { useSessionStore } from '@/stores/session.ts';

const session = useSessionStore();
const route = useRoute();
const router = useRouter();

/** Where the person was going, as a path on this site. */
const redirect = computed(() => {
  const { redirect } = route.query;
  // Only a path on this site: "//host" or "/\host" would be read as another website.
  return typeof redirect === 'string' && /^\/(?![/\\])/.test(redirect) ? redirect : undefined;
});
/** Why a trip to Google ended here, from the address: see `google-routes.ts`. */
const GOOGLE_REASONS = ['not_configured', 'cancelled', 'failed', 'suspended', 'barred', 'unverified'] as const;
const googleReason = computed(() => GOOGLE_REASONS.find((reason) => reason === route.query.google));

const { values, errors, formError, failureCode, pending, onSubmit } = useForm(
  loginSchema,
  { email: '', password: '' },
  async (input) => {
    await session.login(input);
    await router.push(redirect.value ?? { name: 'home' });
  },
);
</script>

<template>
  <AuthPage :title="$t('login.title')">
    <v-alert v-if="googleReason" type="error" role="alert" class="mb-4">{{ $t(`google.errors.${googleReason}`) }}</v-alert>
    <PrivacyContact v-if="googleReason === 'suspended' || googleReason === 'barred'" about="suspended" class="mb-4 text-sm" />
    <GoogleButton :next="redirect" />
    <p class="divider" aria-hidden="true"><span>{{ $t('google.or') }}</span></p>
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

<style scoped>
.divider {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-block: 20px;
  color: var(--c-text-muted);
  font-size: 0.875rem;
}
.divider::before,
.divider::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--c-line);
}
</style>
