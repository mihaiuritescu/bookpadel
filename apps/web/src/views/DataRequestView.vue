<script setup lang="ts">
import type { DeletionPlan } from '@bookpadel/shared';
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ApiError } from '@/api/client.ts';
import { dataRequestApi } from '@/api/data-requests.ts';
import AuthPage from '@/components/AuthPage.vue';
import DeletionSummary from '@/components/DeletionSummary.vue';
import LoadState from '@/components/LoadState.vue';
import Skel from '@/components/Skel.vue';
import { useAction } from '@/composables/useAction.ts';
import { useEmailLink } from '@/composables/useEmailLink.ts';
import { useErrorText } from '@/composables/useErrorText.ts';
import { useToastStore } from '@/stores/toast.ts';

/** For a suspended player, from the link an admin had sent to their address. */
const { token } = useEmailLink();
const { t } = useI18n();
const { errorText } = useErrorText();
const toast = useToastStore();

const plan = ref<DeletionPlan>();
const state = ref<'loading' | 'ready' | 'failed' | 'invalid' | 'deleted'>(token ? 'loading' : 'invalid');
async function load() {
  state.value = 'loading';
  try {
    plan.value = await dataRequestApi.plan(token!);
    state.value = 'ready';
  } catch (error) {
    state.value = error instanceof ApiError && error.code === 'token_invalid' ? 'invalid' : 'failed';
  }
}
onMounted(() => {
  if (token) void load();
});

const download = useAction();
const startDownload = () =>
  download.run(async () => {
    await dataRequestApi.prepareExport(token!);
    const link = document.createElement('a');
    link.href = dataRequestApi.exportUrl;
    link.download = '';
    link.click();
  }, t('dataExport.started'));

const deleteMessages = ref(false);
const confirmOpen = ref(false);
const deleting = ref(false);
async function remove() {
  deleting.value = true;
  try {
    await dataRequestApi.remove({ token: token!, version: plan.value!.version, deleteMessages: deleteMessages.value });
    state.value = 'deleted';
  } catch (error) {
    toast.show(errorText(error), 'error');
    await load();
  } finally {
    deleting.value = false;
    confirmOpen.value = false;
  }
}
</script>

<template>
  <AuthPage :title="$t('dataRequest.title')" :lead="state === 'deleted' || state === 'invalid' ? undefined : $t('dataRequest.lead')">
    <v-alert v-if="state === 'deleted'" type="success" role="status">{{ $t('deleteAccount.done') }}</v-alert>
    <v-alert v-else-if="state === 'invalid'" type="error" role="alert">{{ $t('dataRequest.invalid') }}</v-alert>
    <LoadState v-else-if="state !== 'ready'" :failed="state === 'failed'" @retry="load">
      <Skel v-for="row in 4" :key="row" height="44px" class="mb-3" />
    </LoadState>
    <template v-else>
      <v-btn color="primary" variant="outlined" :loading="download.pending.value" @click="startDownload">
        {{ $t('dataExport.button') }}
      </v-btn>
      <h2 class="mt-10 mb-3">{{ $t('deleteAccount.title') }}</h2>
      <p class="mb-4 font-semibold">{{ $t('deleteAccount.warning') }}</p>
      <DeletionSummary :plan="plan" />
      <p class="text-muted">{{ $t('dataRequest.barred') }}</p>
      <v-checkbox
        v-model="deleteMessages"
        :label="$t('deleteAccount.messages')"
        :hint="$t('deleteAccount.messagesHint')"
        persistent-hint
        color="primary"
        class="my-4"
      />
      <v-btn color="error" variant="outlined" @click="confirmOpen = true">{{ $t('deleteAccount.button') }}</v-btn>
      <v-dialog v-model="confirmOpen" max-width="440" :persistent="deleting" :aria-label="$t('deleteAccount.button')">
        <v-card :title="$t('deleteAccount.button')" :text="$t('deleteAccount.warning')">
          <v-card-actions>
            <v-spacer />
            <v-btn variant="text" :disabled="deleting" @click="confirmOpen = false">{{ $t('common.cancel') }}</v-btn>
            <v-btn variant="flat" color="error" :loading="deleting" @click="remove">{{ $t('deleteAccount.confirm') }}</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>
    </template>
  </AuthPage>
</template>
