<script setup lang="ts">
import { exportDataSchema } from '@bookpadel/shared';
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { accountApi } from '@/api/account.ts';
import PasswordField from '@/components/PasswordField.vue';
import { useForm } from '@/composables/useForm.ts';
import SetPasswordNotice from '@/components/SetPasswordNotice.vue';
import { useSessionStore } from '@/stores/session.ts';
import { useToastStore } from '@/stores/toast.ts';

const props = defineProps<{ email: string; isPlayer: boolean }>();
const toast = useToastStore();
const session = useSessionStore();
const { t } = useI18n();
const open = ref(false);

const form = useForm(exportDataSchema, { password: '' }, async ({ password }) => {
  await accountApi.prepareExport(password);
  open.value = false;
  // A link and not a request: the file can be large, and the browser shows its progress.
  const link = document.createElement('a');
  link.href = accountApi.exportUrl;
  link.download = '';
  link.click();
  toast.show(t('dataExport.started'));
});
</script>

<template>
  <div>
    <v-btn color="primary" variant="outlined" aria-haspopup="dialog" @click="open = true">
      {{ $t('dataExport.button') }}
    </v-btn>
    <!-- Stays while the password is checked, or a refusal would go unseen. Forgets it however it closes. -->
    <v-dialog v-model="open" max-width="460" :persistent="form.pending.value" :aria-label="$t('dataExport.button')" @after-leave="form.reset">
      <v-card :title="$t('dataExport.button')">
        <form novalidate @submit.prevent="form.onSubmit">
          <v-card-text>
            <p class="mb-4 text-muted">{{ $t(props.isPlayer ? 'dataExport.player' : 'dataExport.other') }}</p>
            <v-alert v-if="form.formError.value" type="error" role="alert" class="mb-4">{{ form.formError.value }}</v-alert>
            <input type="text" hidden autocomplete="username" :value="props.email" />
            <SetPasswordNotice v-if="session.user && !session.user.hasPassword" :email="props.email" />
            <PasswordField
              v-else
              v-model="form.values.password"
              :label="$t('dataExport.password')"
              :error="form.errors.value.password"
              autofocus
            />
          </v-card-text>
          <v-card-actions>
            <v-spacer />
            <v-btn variant="text" :disabled="form.pending.value" @click="open = false">{{ $t('common.cancel') }}</v-btn>
            <v-btn type="submit" variant="flat" color="primary" :disabled="session.user?.hasPassword === false" :loading="form.pending.value">{{ $t('dataExport.confirm') }}</v-btn>
          </v-card-actions>
        </form>
      </v-card>
    </v-dialog>
  </div>
</template>
