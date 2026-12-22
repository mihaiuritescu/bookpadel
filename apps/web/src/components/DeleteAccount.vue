<script setup lang="ts">
import { deleteAccountSchema, type DeletionPlan } from '@bookpadel/shared';
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { accountApi } from '@/api/account.ts';
import DeletionSummary from '@/components/DeletionSummary.vue';
import LoadState from '@/components/LoadState.vue';
import PasswordField from '@/components/PasswordField.vue';
import SetPasswordNotice from '@/components/SetPasswordNotice.vue';
import Skel from '@/components/Skel.vue';
import { useForm } from '@/composables/useForm.ts';
import { useSessionStore } from '@/stores/session.ts';
import { useToastStore } from '@/stores/toast.ts';

defineProps<{ email: string }>();
const { t } = useI18n();
const session = useSessionStore();
const toast = useToastStore();
const router = useRouter();

const open = ref(false);
const plan = ref<DeletionPlan>();
const failed = ref(false);

async function load() {
  failed.value = false;
  plan.value = undefined;
  try {
    plan.value = await accountApi.deletionPlan();
  } catch {
    failed.value = true;
  }
}

const form = useForm(
  deleteAccountSchema.pick({ password: true, deleteMessages: true }),
  { password: '', deleteMessages: false },
  async (input) => {
    if (!plan.value) return;
    await accountApi.remove({ ...input, version: plan.value.version });
    open.value = false;
    session.setUser(null);
    await router.replace({ name: 'landing' });
    toast.show(t('deleteAccount.done'));
  },
);
// What they saw is no longer true, so they see the new one before confirming again.
watch(form.failureCode, (code) => {
  if (code === 'deletion_changed') void load();
});

function show() {
  open.value = true;
  void load();
}
</script>

<template>
  <div>
    <v-btn color="error" variant="outlined" aria-haspopup="dialog" @click="show">{{ $t('deleteAccount.button') }}</v-btn>
    <v-dialog
      v-model="open"
      max-width="520"
      scrollable
      :persistent="form.pending.value"
      :aria-label="$t('deleteAccount.button')"
      @after-leave="form.reset"
    >
      <!-- The form is the card, so that only the middle scrolls and the buttons stay in sight. -->
      <v-card tag="form" novalidate :title="$t('deleteAccount.button')" @submit.prevent="form.onSubmit">
        <v-card-text>
          <p class="mb-4 font-semibold">{{ $t('deleteAccount.warning') }}</p>
          <LoadState v-if="!plan" :failed="failed" class="mb-4" @retry="load">
            <Skel v-for="row in 2" :key="row" height="44px" class="mb-2" />
          </LoadState>
          <DeletionSummary :plan="plan" />
          <p class="mb-2 text-muted">{{ $t('deleteAccount.exportFirst') }}</p>

          <v-checkbox
            v-model="form.values.deleteMessages"
            :label="$t('deleteAccount.messages')"
            :hint="$t('deleteAccount.messagesHint')"
            persistent-hint
            color="primary"
            class="mb-4"
          />
          <v-alert v-if="form.formError.value" type="error" role="alert" class="mb-4">{{ form.formError.value }}</v-alert>
          <input type="text" hidden autocomplete="username" :value="email" />
          <SetPasswordNotice v-if="session.user && !session.user.hasPassword" :email="email" />
          <PasswordField v-else v-model="form.values.password" :label="$t('deleteAccount.password')" :error="form.errors.value.password" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="form.pending.value" @click="open = false">{{ $t('common.cancel') }}</v-btn>
          <v-btn type="submit" variant="flat" color="error" :disabled="!plan || session.user?.hasPassword === false" :loading="form.pending.value">
            {{ $t('deleteAccount.confirm') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>
