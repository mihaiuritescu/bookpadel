<script setup lang="ts">
import { dataLookupSchema, type AdminDataAccount } from '@bookpadel/shared';
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { adminDataRequestApi } from '@/api/data-requests.ts';
import { useAction } from '@/composables/useAction.ts';
import { useForm } from '@/composables/useForm.ts';
import { useFormat } from '@/composables/useFormat.ts';

const { t } = useI18n();
const { date } = useFormat();
const { pending, run } = useAction();
/** The address that was looked up: the field can be edited afterwards. */
const found = ref<{ email: string; result: AdminDataAccount }>();

const search = useForm(dataLookupSchema, { email: '' }, async ({ email }) => {
  found.value = undefined;
  found.value = { email, result: await adminDataRequestApi.lookUp(email) };
});

const sendLink = (email: string) => run(() => adminDataRequestApi.sendLink(email), t('dataRequests.sent'));
async function allow(email: string) {
  const done = await run(() => adminDataRequestApi.allow(email), t('dataRequests.allowed'));
  if (done) found.value = { email, result: await adminDataRequestApi.lookUp(email) };
}
</script>

<template>
  <div class="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
    <h1>{{ $t('titles.adminDataRequests') }}</h1>
    <p class="mt-3 max-w-prose text-muted">{{ $t('dataRequests.lead') }}</p>
    <form novalidate class="tile mt-6" @submit.prevent="search.onSubmit">
      <v-alert v-if="search.formError.value" type="error" role="alert" class="mb-4">{{ search.formError.value }}</v-alert>
      <v-text-field v-model="search.values.email" :label="$t('fields.email')" type="email" :error-messages="search.errors.value.email" />
      <v-btn type="submit" color="primary" class="mt-3" :loading="search.pending.value">{{ $t('dataRequests.search') }}</v-btn>
    </form>

    <section v-if="found" class="tile mt-4" aria-live="polite">
      <h2 class="wrap-anywhere">{{ found.email }}</h2>
      <template v-if="found.result.account">
        <p class="mt-2 wrap-anywhere">
          {{ $t('dataRequests.account', { name: found.result.account.name, date: date(found.result.account.createdAt) }) }}
        </p>
        <template v-if="found.result.account.role === 'player' && found.result.account.isSuspended">
          <p class="mt-2">{{ $t('dataRequests.suspended') }}</p>
          <v-btn color="primary" class="mt-3" :loading="pending" @click="sendLink(found.email)">{{ $t('dataRequests.send') }}</v-btn>
        </template>
        <p v-else-if="found.result.account.role === 'player'" class="mt-2 text-muted">{{ $t('dataRequests.canDoItThemselves') }}</p>
        <p v-else class="mt-2 text-muted">{{ $t('dataRequests.notPlayer') }}</p>
      </template>
      <p v-else class="mt-2 text-muted">{{ $t('dataRequests.none') }}</p>
      <template v-if="found.result.barred">
        <p class="mt-4">
          {{ $t('dataRequests.barred', { since: date(found.result.barred.since), until: date(found.result.barred.until) }) }}
          <template v-if="found.result.barred.reason">{{ $t(`player.reasons.${found.result.barred.reason}`) }}.</template>
        </p>
        <v-btn variant="outlined" color="primary" class="mt-3" :loading="pending" @click="allow(found.email)">{{ $t('dataRequests.allow') }}</v-btn>
      </template>
    </section>
  </div>
</template>

<style scoped>
.tile {
  padding: 24px;
  border-radius: var(--radius-xl);
  background: var(--c-surface);
}
</style>
