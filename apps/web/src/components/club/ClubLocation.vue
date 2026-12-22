<script setup lang="ts">
import type { ClubDetails } from '@bookpadel/shared';
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { clubApi } from '@/api/clubs.ts';
import ClubMap from '@/components/club/ClubMap.vue';
import { useAction } from '@/composables/useAction.ts';
import { useClubStore } from '@/stores/club.ts';

const props = defineProps<{ club: ClubDetails }>();
const store = useClubStore();
const { t } = useI18n();
const { pending, run } = useAction();

type Pin = { lat: number; lng: number };
// The pin is only saved when asked, so a slip of the mouse does not move it for the players.
const isEditing = ref(false);
const draft = ref<Pin | null>(null);

function start() {
  draft.value = props.club.location;
  isEditing.value = true;
}
async function save(location: Pin | null, message: string) {
  if (await run(() => store.apply(clubApi.saveLocation({ location })), message)) isEditing.value = false;
}
</script>

<template>
  <div>
    <template v-if="isEditing">
      <p class="mb-3 text-muted">{{ $t('club.details.pinTip') }}</p>
      <ClubMap :location="draft" editable :label="$t('club.details.mapLabel')" @pick="draft = $event" />
      <div class="mt-4 flex flex-wrap gap-3">
        <v-btn color="primary" size="large" :disabled="!draft" :loading="pending" @click="save(draft, t('club.details.pinSaved'))">{{ $t('common.save') }}</v-btn>
        <v-btn variant="text" size="large" :disabled="pending" @click="isEditing = false">{{ $t('common.cancel') }}</v-btn>
        <v-btn v-if="club.location" variant="text" size="large" color="error" :disabled="pending" @click="save(null, t('club.details.pinRemoved'))">
          {{ $t('club.details.removePin') }}
        </v-btn>
      </div>
    </template>
    <template v-else>
      <ClubMap v-if="club.location" :location="club.location" :label="$t('club.details.mapLabel')" />
      <p v-else class="text-muted">{{ $t('club.details.noLocation') }}</p>
      <v-btn variant="outlined" color="primary" class="mt-4" @click="start">
        {{ club.location ? $t('club.details.editPin') : $t('club.details.placePin') }}
      </v-btn>
    </template>
  </div>
</template>
