<script setup lang="ts">
import { changePasswordSchema, updateMeSchema, type PreferredSide } from '@bookpadel/shared';
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { accountApi } from '@/api/account.ts';
import AvatarUpload from '@/components/AvatarUpload.vue';
import BillingProfile from '@/components/billing/BillingProfile.vue';
import PrivacyContact from '@/components/PrivacyContact.vue';
import DataExport from '@/components/DataExport.vue';
import DeleteAccount from '@/components/DeleteAccount.vue';
import LevelPicker from '@/components/LevelPicker.vue';
import PasswordField from '@/components/PasswordField.vue';
import SetPasswordNotice from '@/components/SetPasswordNotice.vue';
import PlayerStatsCard from '@/components/PlayerStatsCard.vue';
import SidePicker from '@/components/SidePicker.vue';
import BentoTile from '@/components/ui/BentoTile.vue';
import UserAvatar from '@/components/UserAvatar.vue';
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
    isEditingDetails.value = false;
  },
);
// A card shows its values first and becomes a form when asked.
const isEditingDetails = ref(false);
function cancelDetails() {
  // Back to what is saved, which after a save is not what the form started with.
  details.reset();
  Object.assign(details.values, { firstName: session.user?.firstName, lastName: session.user?.lastName });
  isEditingDetails.value = false;
}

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
    isEditingGame.value = false;
  },
);
const isEditingGame = ref(false);
function cancelGame() {
  const saved = session.user?.player;
  game.reset();
  Object.assign(game.values, { level: saved?.level ?? null, preferredSide: saved?.preferredSide ?? null });
  isEditingGame.value = false;
}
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
onMounted(() => {
  if (user.role === 'player' && !billing.details) void billing.load();
});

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
  <div v-if="session.user" class="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
    <h1>{{ $t('profile.title') }}</h1>

    <div class="bento mt-6">
    <BentoTile as="section" tone="brand" class="hero wide">
      <UserAvatar :user="session.user" :size="72" class="ring-3 ring-surface" />
      <div class="grow">
        <p class="text-xl font-bold wrap-anywhere">{{ session.user.firstName }} {{ session.user.lastName }}</p>
        <p class="opacity-85 wrap-anywhere">{{ session.user.email }}</p>
      </div>
      <dl v-if="session.user.role === 'player' && session.user.player">
        <div>
          <dt>{{ $t('home.level') }}</dt>
          <dd>{{ session.user.player.level === null ? '–' : $n(session.user.player.level, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }}</dd>
        </div>
        <div v-if="session.user.player.preferredSide">
          <dt>{{ $t('home.side') }}</dt>
          <dd>{{ $t(`side.${session.user.player.preferredSide}`) }}</dd>
        </div>
      </dl>
    </BentoTile>

    <BentoTile v-if="session.user.role === 'player'" as="section" class="wide o3">
      <div>
        <h2>{{ $t('stats.title') }}</h2>
        <p class="mt-2 text-muted">{{ $t('stats.hint') }}</p>
      </div>
      <PlayerStatsCard />
    </BentoTile>

    <div class="col">
    <BentoTile as="section" class="o1">
      <h2>{{ $t('profile.details') }}</h2>
      <AvatarUpload :user="session.user" />
      <dl v-if="!isEditingDetails" class="facts">
        <div><dt>{{ $t('fields.firstName') }}</dt><dd>{{ session.user.firstName }}</dd></div>
        <div><dt>{{ $t('fields.lastName') }}</dt><dd>{{ session.user.lastName }}</dd></div>
        <div class="full"><dt>{{ $t('fields.email') }}</dt><dd class="wrap-anywhere">{{ session.user.email }}</dd></div>
      </dl>
      <div v-if="!isEditingDetails"><v-btn variant="outlined" color="primary" @click="isEditingDetails = true">{{ $t('common.edit') }}</v-btn></div>
      <form v-else novalidate @submit.prevent="details.onSubmit">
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
        <v-text-field :model-value="session.user.email" :label="$t('fields.email')" readonly />
        <div class="mt-5 flex flex-wrap gap-3">
          <v-btn type="submit" color="primary" :loading="details.pending.value">{{ $t('profile.save') }}</v-btn>
          <v-btn variant="text" :disabled="details.pending.value" @click="cancelDetails">{{ $t('common.cancel') }}</v-btn>
        </div>
      </form>
    </BentoTile>

    <BentoTile v-if="session.user.player" as="section" class="o4">
      <h2>{{ $t('profile.privacy') }}</h2>
      <v-switch
        v-model="isSearchable"
        :label="$t('profile.searchable')"
        :hint="$t('profile.searchableHint')"
        :readonly="privacy.pending.value"
        persistent-hint
        color="primary"
       
        @update:model-value="saveSearchable"
      />
    </BentoTile>

    <BentoTile v-if="session.user.role === 'player'" as="section" class="o5">
      <div>
        <h2>{{ $t('billing.profileTitle') }}</h2>
        <p class="mt-2 text-muted">{{ $t('billing.profileHint') }}</p>
      </div>
      <BillingProfile />
    </BentoTile>
    </div>
    <div class="col">
    <BentoTile v-if="session.user.role === 'player'" as="section" class="o2">
      <h2>{{ $t('profile.game') }}</h2>
      <div v-if="isLevelLocked" data-testid="computed-level">
        <p class="text-h6">{{ $t('profile.levelNow', { level: (session.user.player?.level ?? 0).toFixed(1) }) }}</p>
        <p class="text-muted">{{ $t(`profile.reliability.${reliability}`) }}. {{ $t('profile.levelComputed') }}</p>
      </div>
      <dl v-if="!isEditingGame" class="facts">
        <div v-if="!isLevelLocked">
          <dt>{{ $t('level.label') }}</dt>
          <dd>{{ session.user.player?.level == null ? '–' : $n(session.user.player.level, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }}</dd>
        </div>
        <div>
          <dt>{{ $t('side.label') }}</dt>
          <dd>{{ session.user.player?.preferredSide ? $t(`side.${session.user.player.preferredSide}`) : '–' }}</dd>
        </div>
      </dl>
      <div v-if="!isEditingGame"><v-btn variant="outlined" color="primary" @click="isEditingGame = true">{{ $t('common.edit') }}</v-btn></div>
      <form v-else novalidate @submit.prevent="game.onSubmit">
        <v-alert v-if="game.formError.value" type="error" role="alert" class="mb-4">{{ game.formError.value }}</v-alert>
        <LevelPicker v-if="!isLevelLocked" v-model="game.values.level" :error="game.errors.value.level" />
        <SidePicker v-model="game.values.preferredSide" class="mt-6" :error="game.errors.value.preferredSide" />
        <div class="mt-6 flex flex-wrap gap-3">
          <v-btn type="submit" color="primary" :loading="game.pending.value">{{ $t('profile.save') }}</v-btn>
          <v-btn variant="text" :disabled="game.pending.value" @click="cancelGame">{{ $t('common.cancel') }}</v-btn>
        </div>
      </form>
    </BentoTile>

    <BentoTile as="section" class="o6">
      <h2>{{ $t('profile.security') }}</h2>
      <SetPasswordNotice v-if="!session.user.hasPassword" :email="session.user.email" />
      <form v-else novalidate class="flex flex-col gap-3" @submit.prevent="password.onSubmit">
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
    </BentoTile>

    <BentoTile as="section" class="o7">
      <h2>{{ $t('dataExport.title') }}</h2>
      <DataExport :email="session.user.email" :is-player="session.user.role === 'player'" />
    </BentoTile>

    <BentoTile as="section" class="o8">
      <h2>{{ $t('deleteAccount.title') }}</h2>
      <DeleteAccount v-if="session.user.role === 'player'" :email="session.user.email" />
      <PrivacyContact v-else about="deletion" class="text-muted" />
    </BentoTile>
    </div>
    </div>
  </div>
</template>

<style scoped>
.bento {
  display: grid;
  gap: 16px;
  align-items: start;
}
/* Phones: one column, in reading order. The two columns below only group tiles for wide screens. */
.col {
  display: contents;
}
.o1 { order: 1; }
.o2 { order: 2; }
.o3 { order: 3; }
.o4 { order: 4; }
.o5 { order: 5; }
.o6 { order: 6; }
.o7 { order: 7; }
.o8 { order: 8; }
/* Wide screens: two columns that each stack their own tiles, so a tall card leaves no gap beside a short one. */
@media (min-width: 900px) {
  .bento {
    grid-template-columns: 1fr 1fr;
  }
  .wide {
    grid-column: 1 / -1;
  }
  /* The order is for the single column; here the stats sit under the hero, before the columns. */
  .o3 {
    order: 0;
  }
  .col {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
}
.bento section {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: clamp(20px, 3vw, 28px);
}
.hero {
  flex-direction: row !important;
  flex-wrap: wrap;
  align-items: center;
  gap: 20px 28px !important;
}
.facts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px 20px;
  margin: 0;
}
.facts .full {
  grid-column: 1 / -1;
}
.facts dt {
  color: var(--c-text-muted);
  font-size: 0.875rem;
}
.facts dd {
  margin: 0;
  font-size: 1.125rem;
  font-weight: 650;
}
.hero dl {
  display: flex;
  gap: 28px;
  margin: 0;
}
.hero dt {
  font-size: 0.875rem;
  opacity: 0.85;
}
.hero dd {
  margin: 0;
  font-size: 1.375rem;
  font-weight: 750;
}
/* In dark the brand colour is the tile's own lime: an avatar without a photo would vanish. */
.hero :deep(.rounded-full:not(:has(img))) {
  background: var(--c-on-brand);
  color: var(--c-brand);
}
</style>
