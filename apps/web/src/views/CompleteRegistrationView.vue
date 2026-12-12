<script setup lang="ts">
import { completeRegistrationSchema } from '@bookpadel/shared';
import { useRouter } from 'vue-router';
import AccountEmail from '@/components/AccountEmail.vue';
import AuthPage from '@/components/AuthPage.vue';
import PasswordField from '@/components/PasswordField.vue';
import { useEmailLink } from '@/composables/useEmailLink.ts';
import { useForm } from '@/composables/useForm.ts';
import { useSessionStore } from '@/stores/session.ts';

const { token, email } = useEmailLink();
const router = useRouter();
const session = useSessionStore();

const { values, errors, formError, pending, onSubmit } = useForm(
  completeRegistrationSchema.pick({ password: true }),
  { password: '' },
  async ({ password }) => {
    await session.completeRegistration(token!, password);
    await router.push({ name: session.user?.role === 'player' ? 'welcome' : 'home' });
  },
);
</script>

<template>
  <AuthPage :title="$t('complete.title')" :lead="token ? $t('complete.lead') : undefined">
    <form v-if="token" novalidate class="flex flex-col gap-3" @submit.prevent="onSubmit">
      <v-alert v-if="formError" type="error" role="alert">{{ formError }}</v-alert>
      <AccountEmail :email="email" />
      <PasswordField v-model="values.password" :label="$t('fields.password')" :error="errors.password" is-new />
      <v-btn type="submit" color="primary" size="large" block class="mt-2" :loading="pending">
        {{ $t('complete.submit') }}
      </v-btn>
    </form>
    <v-alert v-else type="error">{{ $t('complete.missingToken') }}</v-alert>
    <p v-if="!token || formError" class="mt-6 flex flex-wrap gap-x-6 gap-y-3">
      <RouterLink :to="{ name: 'register' }" class="link">{{ $t('complete.again') }}</RouterLink>
      <RouterLink :to="{ name: 'login' }" class="link">{{ $t('nav.login') }}</RouterLink>
    </p>
  </AuthPage>
</template>
