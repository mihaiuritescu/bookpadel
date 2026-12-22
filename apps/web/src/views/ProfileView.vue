<script setup lang="ts">
import { changePasswordSchema, updateMeSchema, type PreferredSide } from '@bookpadel/shared';
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { accountApi } from '@/api/account.ts';
import { billingApi } from '@/api/billing.ts';
import AvatarUpload from '@/components/AvatarUpload.vue';
import CompanyForm from '@/components/billing/CompanyForm.vue';
import PrivacyContact from '@/components/PrivacyContact.vue';
import PersonForm from '@/components/billing/PersonForm.vue';
import DataExport from '@/components/DataExport.vue';
import DeleteAccount from '@/components/DeleteAccount.vue';
import LevelPicker from '@/components/LevelPicker.vue';
import LoadState from '@/components/LoadState.vue';
import PasswordField from '@/components/PasswordField.vue';
import SetPasswordNotice from '@/components/SetPasswordNotice.vue';
import PlayerStatsCard from '@/components/PlayerStatsCard.vue';
import SidePicker from '@/components/SidePicker.vue';
import Skel from '@/components/Skel.vue';
import { useAction } from '@/composables/useAction.ts';
import { useForm } from '@/composables/useForm.ts';
import { useBillingStore } from '@/stores/billing.ts';
import { useSessionStore } from '@/stores/session.ts';
import { useToastStore } from '@/stores/toast.ts';

const session = useSessionStore();
const toast = useToastStore();
const { t } = useI18n();
// The router only opens this page for logged-in people.
const user = session.user!;

const details = useForm(
  updateMeSchema.pick({ firstName: true, lastName: true }).required(),
  { firstName: user.firstName, lastName: user.lastName },
  async (input) => {
    await session.update(input);
    toast.show(t('profile.saved'));
  },
);

const game = useForm(
  updateMeSchema.pick({ level: true, preferredSide: true }).required(),
  {
    level: (user.player?.level ?? null) as number | null,
    preferredSide: (user.player?.preferredSide ?? null) as PreferredSide | null,
  },
  async (input) => {
    // A level that comes from matches is not sent back: it cannot be set by hand any more.
    await session.update(isLevelLocked.value ? { preferredSide: input.preferredSide } : input);
    toast.show(t('profile.saved'));
  },
);
const isLevelLocked = computed(() => session.user?.player?.isLevelLocked ?? false);
const reliability = computed(() => {
  const value = session.user?.player?.levelReliability ?? 0;
  return value < 0.34 ? 'low' : value < 0.67 ? 'medium' : 'high';
});

const privacy = useAction();
const isSearchable = ref(user.player?.isSearchable ?? true);
/** The switch moves at once, and back if it could not be saved. */
async function saveSearchable() {
  const wanted = isSearchable.value;
  if (!(await privacy.run(() => session.update({ isSearchable: wanted }), t('profile.saved')))) isSearchable.value = !wanted;
}

const billing = useBillingStore();
const removal = useAction();
onMounted(() => {
  if (user.role === 'player' && !billing.details) void billing.load();
});
const removeCompany = () => removal.run(() => billing.apply(billingApi.removeCompany()), t('billing.removed'));

const password = useForm(
  changePasswordSchema,
  { currentPassword: '', newPassword: '' },
  async (input) => {
    await accountApi.changePassword(input);
    password.reset();
    toast.show(t('profile.passwordChanged'));
  },
);
</script>

<template>
  <div v-if="session.user" class="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6 sm:py-14">
    <h1>{{ $t('profile.title') }}</h1>

    <section>
      <h2>{{ $t('profile.details') }}</h2>
      <form novalidate class="max-w-lg" @submit.prevent="details.onSubmit">
        <AvatarUpload :user="session.user" class="mb-7" />
        <v-alert v-if="details.formError.value" type="error" role="alert" class="mb-4">
          {{ details.formError.value }}
        </v-alert>
        <div class="grid gap-3 sm:grid-cols-2">
          <v-text-field
            v-model="details.values.firstName"
            :label="$t('fields.firstName')"
            autocomplete="given-name"
            :error-messages="details.errors.value.firstName"
          />
          <v-text-field
            v-model="details.values.lastName"
            :label="$t('fields.lastName')"
            autocomplete="family-name"
            :error-messages="details.errors.value.lastName"
          />
        </div>
        <v-text-field
          :model-value="session.user.email"
          :label="$t('fields.email')"
          readonly
        />
        <v-btn type="submit" color="primary" class="mt-5" :loading="details.pending.value">
          {{ $t('profile.save') }}
        </v-btn>
      </form>
    </section>

    <section v-if="session.user.role === 'player'">
      <h2>{{ $t('profile.game') }}</h2>
      <form novalidate class="max-w-lg" @submit.prevent="game.onSubmit">
        <v-alert v-if="game.formError.value" type="error" role="alert" class="mb-4">{{ game.formError.value }}</v-alert>
        <div v-if="isLevelLocked" data-testid="computed-level">
          <p class="text-h6">{{ $t('profile.levelNow', { level: (session.user.player?.level ?? 0).toFixed(1) }) }}</p>
          <p class="text-muted">{{ $t(`profile.reliability.${reliability}`) }}. {{ $t('profile.levelComputed') }}</p>
        </div>
        <LevelPicker v-else v-model="game.values.level" :error="game.errors.value.level" />
        <SidePicker v-model="game.values.preferredSide" class="mt-6" :error="game.errors.value.preferredSide" />
        <v-btn type="submit" color="primary" class="mt-6" :loading="game.pending.value">{{ $t('profile.save') }}</v-btn>
      </form>
    </section>

    <section v-if="session.user.role === 'player'">
      <div>
        <h2>{{ $t('stats.title') }}</h2>
        <p class="mt-2 text-muted">{{ $t('stats.hint') }}</p>
      </div>
      <PlayerStatsCard />
    </section>

    <section v-if="session.user.player">
      <h2>{{ $t('profile.privacy') }}</h2>
      <v-switch
        v-model="isSearchable"
        :label="$t('profile.searchable')"
        :hint="$t('profile.searchableHint')"
        :readonly="privacy.pending.value"
        persistent-hint
        color="primary"
        class="max-w-lg"
        @update:model-value="saveSearchable"
      />
    </section>

    <section v-if="session.user.role === 'player'">
      <div>
        <h2>{{ $t('billing.profileTitle') }}</h2>
        <p class="mt-2 text-muted">{{ $t('billing.profileHint') }}</p>
      </div>
      <LoadState v-if="!billing.details" :failed="billing.failed" class="max-w-lg" @retry="billing.load">
        <Skel v-for="row in 4" :key="row" height="56px" class="mb-3" />
      </LoadState>
      <div v-else class="max-w-lg">
        <h3 class="mb-3 font-semibold">{{ $t('billing.to.person') }}</h3>
        <PersonForm :person="billing.details.person" />
        <h3 class="mt-8 mb-3 font-semibold">{{ $t('billing.to.company') }}</h3>
        <!-- Starts empty again once the company is removed. -->
        <CompanyForm :key="String(!!billing.details.company)" :company="billing.details.company">
          <v-btn v-if="billing.details.company" variant="text" color="error" :loading="removal.pending.value" @click="removeCompany">{{ $t('billing.remove') }}</v-btn>
        </CompanyForm>
      </div>
    </section>

    <section>
      <h2>{{ $t('profile.security') }}</h2>
      <SetPasswordNotice v-if="!session.user.hasPassword" :email="session.user.email" class="max-w-lg" />
      <form v-else novalidate class="flex max-w-lg flex-col gap-3" @submit.prevent="password.onSubmit">
        <v-alert v-if="password.formError.value" type="error" role="alert">{{ password.formError.value }}</v-alert>
        <input type="text" hidden autocomplete="username" :value="session.user.email" />
        <PasswordField
          v-model="password.values.currentPassword"
          :label="$t('fields.currentPassword')"
          :error="password.errors.value.currentPassword"
        />
        <PasswordField
          v-model="password.values.newPassword"
          :label="$t('fields.newPassword')"
          :error="password.errors.value.newPassword"
          is-new
        />
        <div class="mt-2">
          <v-btn type="submit" color="primary" :loading="password.pending.value">
            {{ $t('profile.changePassword') }}
          </v-btn>
        </div>
      </form>
    </section>

    <section>
      <h2>{{ $t('dataExport.title') }}</h2>
      <DataExport :email="session.user.email" :is-player="session.user.role === 'player'" />
    </section>

    <section>
      <h2>{{ $t('deleteAccount.title') }}</h2>
      <DeleteAccount v-if="session.user.role === 'player'" :email="session.user.email" />
      <PrivacyContact v-else about="deletion" class="max-w-lg text-muted" />
    </section>
  </div>
</template>

<style scoped>
section {
  display: grid;
  gap: 20px;
  margin-top: 32px;
  padding-top: 32px;
  border-top: 1px solid var(--c-line);
}
@media (min-width: 800px) {
  section {
    grid-template-columns: 1fr 2fr;
  }
}
</style>
