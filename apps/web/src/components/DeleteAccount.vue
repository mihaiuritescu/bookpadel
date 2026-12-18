<script setup lang="ts">
import { deleteAccountSchema, formatTime, type DeletionMatch, type DeletionPlan } from '@bookpadel/shared';
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { accountApi } from '@/api/account.ts';
import LoadState from '@/components/LoadState.vue';
import PasswordField from '@/components/PasswordField.vue';
import Skel from '@/components/Skel.vue';
import { useForm } from '@/composables/useForm.ts';
import { useFormat } from '@/composables/useFormat.ts';
import { useSessionStore } from '@/stores/session.ts';
import { useToastStore } from '@/stores/toast.ts';

defineProps<{ email: string }>();
const { t } = useI18n();
const { shortDay, price } = useFormat();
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

const matchText = (match: DeletionMatch) => `${shortDay(match.date)}, ${formatTime(match.start)}, ${match.clubName}`;
function moneyText(item: { refund: number; charge?: number; keepsPayment: boolean }): string {
  return [
    item.refund > 0 && t('deleteAccount.refund', { amount: price(item.refund) }),
    item.keepsPayment && t('deleteAccount.keeps'),
    !!item.charge && t('deleteAccount.charge', { amount: price(item.charge) }),
  ]
    .filter(Boolean)
    .join(' ');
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
          <template v-else>
            <section v-if="plan.cancels.length > 0">
              <h3>{{ $t('deleteAccount.cancels') }}</h3>
              <ul>
                <li v-for="item in plan.cancels" :key="item.id">
                  {{ matchText(item) }}
                  <span v-if="moneyText(item)" class="money">{{ moneyText(item) }}</span>
                </li>
              </ul>
            </section>
            <section v-if="plan.leaves.length > 0">
              <h3>{{ $t('deleteAccount.leaves') }}</h3>
              <ul>
                <li v-for="item in plan.leaves" :key="item.id">
                  {{ matchText(item) }}
                  <span v-if="moneyText(item)" class="money">{{ moneyText(item) }}</span>
                </li>
              </ul>
            </section>
            <section v-if="plan.owed.length > 0">
              <h3>{{ $t('deleteAccount.owed') }}</h3>
              <ul>
                <li v-for="item in plan.owed" :key="item.id">
                  {{ matchText(item) }}
                  <span class="money">{{ $t('deleteAccount.owes', { amount: price(item.amount) }) }}</span>
                </li>
              </ul>
            </section>
          </template>

          <section>
            <h3>{{ $t('deleteAccount.keptTitle') }}</h3>
            <ul class="text-muted">
              <li>{{ $t('deleteAccount.keptPayments') }}</li>
              <li>{{ $t('deleteAccount.keptMessages') }}</li>
              <li>{{ $t('deleteAccount.keptReports') }}</li>
            </ul>
          </section>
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
          <PasswordField v-model="form.values.password" :label="$t('deleteAccount.password')" :error="form.errors.value.password" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="form.pending.value" @click="open = false">{{ $t('common.cancel') }}</v-btn>
          <v-btn type="submit" variant="flat" color="error" :disabled="!plan" :loading="form.pending.value">
            {{ $t('deleteAccount.confirm') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<style scoped>
section {
  margin-bottom: 16px;
}
h3 {
  margin-bottom: 4px;
  font-weight: 650;
}
ul {
  margin: 0;
  padding-left: 20px;
  list-style: disc;
}
li {
  margin-block: 4px;
  overflow-wrap: anywhere;
}
.money {
  display: block;
  color: var(--color-muted);
}
</style>
