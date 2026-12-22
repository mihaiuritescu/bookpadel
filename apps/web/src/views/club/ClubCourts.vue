<script setup lang="ts">
import { mdiDeleteOutline, mdiPencilOutline } from '@mdi/js';
import { MAX_COURTS, type ClubDetails, type Court } from '@bookpadel/shared';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { clubApi } from '@/api/clubs.ts';
import CourtDialog from '@/components/club/CourtDialog.vue';
import CourtMark from '@/components/CourtMark.vue';
import { useAction } from '@/composables/useAction.ts';
import { useClubStore } from '@/stores/club.ts';

const props = defineProps<{ club: ClubDetails }>();
const store = useClubStore();
const { t } = useI18n();
const { pending, run } = useAction();

const formOpen = ref(false);
const editing = ref<Court | null>(null);
const removeOpen = ref(false);
const removing = ref<Court | null>(null);

/** "Court 3" for the third one, skipping names already used. */
const nextName = computed(() => {
  const used = new Set(props.club.courts.map((court) => court.name));
  let n = props.club.courts.length + 1;
  while (used.has(t('club.courts.defaultName', { n }))) n++;
  return t('club.courts.defaultName', { n });
});

function openForm(court: Court | null) {
  editing.value = court;
  formOpen.value = true;
}
function askRemove(court: Court) {
  removing.value = court;
  removeOpen.value = true;
}
async function remove(court: Court) {
  await run(() => store.apply(clubApi.removeCourt(court.id)), t('club.courts.removed'));
  removeOpen.value = false;
}
</script>

<template>
  <div class="max-w-2xl">
    <p v-if="club.courts.length === 0" class="mb-5 text-muted">{{ $t('club.courts.empty') }}</p>
    <ul v-else class="mb-6 grid list-none gap-2.5 p-0">
      <li v-for="court in club.courts" :key="court.id" class="court" :class="{ 'opacity-60': !court.isActive }">
        <CourtMark :key="court.type" :type="court.type" />
        <div class="min-w-0 grow">
          <strong class="block wrap-anywhere">{{ court.name }}</strong>
          <span class="text-muted">
            {{ $t(`court.type.${court.type}`) }} · {{ $t(`court.environment.${court.environment}`) }}
            <template v-if="!court.isActive"> · {{ $t('court.inactive') }}</template>
          </span>
        </div>
        <v-btn :icon="mdiPencilOutline" variant="text" :aria-label="`${$t('common.edit')}: ${court.name}`" @click="openForm(court)" />
        <v-btn :icon="mdiDeleteOutline" variant="text" :aria-label="`${$t('common.remove')}: ${court.name}`" @click="askRemove(court)" />
      </li>
    </ul>
    <v-btn v-if="club.courts.length < MAX_COURTS" color="primary" @click="openForm(null)">{{ $t('club.courts.add') }}</v-btn>

    <v-dialog v-model="formOpen" max-width="520">
      <CourtDialog :court="editing" :default-name="nextName" @close="formOpen = false" />
    </v-dialog>
    <v-dialog v-model="removeOpen" max-width="440">
      <v-card v-if="removing" :title="$t('club.courts.removeTitle', { name: removing.name })" :text="$t('club.courts.removeText')">
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="removeOpen = false">{{ $t('common.cancel') }}</v-btn>
          <v-btn variant="flat" color="error" :loading="pending" @click="remove(removing)">{{ $t('common.remove') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<style scoped>
.court {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px 18px;
  border-radius: var(--radius-lg);
  background: var(--c-surface);
}
</style>
