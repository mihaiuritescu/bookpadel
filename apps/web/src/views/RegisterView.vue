<script setup lang="ts">
import { ACCOUNT_TYPES, registerSchema, type AccountType } from '@bookpadel/shared';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { accountApi } from '@/api/account.ts';
import AuthPage from '@/components/AuthPage.vue';
import ChoiceCards from '@/components/ChoiceCards.vue';
import GoogleButton from '@/components/GoogleButton.vue';
import { useForm } from '@/composables/useForm.ts';
import { currentLocale } from '@/plugins/i18n.ts';

const route = useRoute();
const { t } = useI18n();
const sentTo = ref('');
const types = computed(() =>
  ACCOUNT_TYPES.map((value) => ({ value, title: t(`register.${value}`), hint: t(`register.${value}Hint`) })),
);

const { values, errors, formError, pending, onSubmit } = useForm(
  registerSchema.omit({ locale: true }),
  {
    accountType: (route.query.type === 'club' ? 'club' : 'player') as AccountType,
    firstName: '',
    lastName: '',
    email: '',
  },
  async (input) => {
    await accountApi.register({ ...input, locale: currentLocale() });
    sentTo.value = input.email;
  },
);
</script>

<template>
  <AuthPage v-if="sentTo" :title="$t('register.sentTitle')" :lead="$t('register.sentText', { email: sentTo })">
    <p class="text-muted">{{ $t('register.sentHelp') }}</p>
    <p class="mt-6">
      <button type="button" class="link cursor-pointer" @click="sentTo = ''">{{ $t('register.sentAgain') }}</button>
    </p>
  </AuthPage>
  <AuthPage v-else :title="$t('register.title')" :lead="$t('register.lead')">
    <form novalidate class="flex flex-col gap-3" @submit.prevent="onSubmit">
      <v-alert v-if="formError" type="error" role="alert">{{ formError }}</v-alert>
      <ChoiceCards v-model="values.accountType" :legend="$t('register.accountType')" :options="types" class="mb-3" />
      <!-- Google makes players only: clubs register by email. -->
      <template v-if="values.accountType === 'player'">
        <GoogleButton />
        <p class="divider" aria-hidden="true"><span>{{ $t('google.orEmail') }}</span></p>
      </template>
      <div class="grid gap-3 sm:grid-cols-2">
        <v-text-field
          v-model="values.firstName"
          :label="$t('fields.firstName')"
          autocomplete="given-name"
          :error-messages="errors.firstName"
        />
        <v-text-field
          v-model="values.lastName"
          :label="$t('fields.lastName')"
          autocomplete="family-name"
          :error-messages="errors.lastName"
        />
      </div>
      <v-text-field
        v-model="values.email"
        :label="$t('fields.email')"
        type="email"
        autocomplete="username"
        :error-messages="errors.email"
      />
      <v-btn type="submit" color="primary" size="large" block class="mt-2" :loading="pending">
        {{ $t('register.submit') }}
      </v-btn>
    </form>
    <p class="mt-6">
      {{ $t('register.haveAccount') }}
      <RouterLink :to="{ name: 'login' }" class="link">{{ $t('nav.login') }}</RouterLink>
    </p>
  </AuthPage>
</template>

<style scoped>
.divider {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-block: 8px;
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
