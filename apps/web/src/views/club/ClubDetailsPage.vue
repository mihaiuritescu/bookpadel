<script setup lang="ts">
import { MAX_PHOTOS, type ClubDetails, type ClubProfileInput } from '@bookpadel/shared';
import { useI18n } from 'vue-i18n';
import { clubApi } from '@/api/clubs.ts';
import ClubPhotos from '@/components/club/ClubPhotos.vue';
import ClubProfileForm from '@/components/club/ClubProfileForm.vue';
import PageSection from '@/components/PageSection.vue';
import { useClubStore } from '@/stores/club.ts';
import { useToastStore } from '@/stores/toast.ts';

defineProps<{ club: ClubDetails }>();
const store = useClubStore();
const toast = useToastStore();
const { t } = useI18n();

async function save(input: ClubProfileInput) {
  await store.apply(clubApi.saveProfile(input));
  toast.show(t('common.saved'));
}
</script>

<template>
  <div>
    <PageSection :title="$t('club.tabs.details')">
      <ClubProfileForm :club="club" :submit-label="$t('common.save')" :save="save" />
    </PageSection>
    <PageSection :title="$t('club.details.photos')" :hint="$t('club.details.photosHint', { max: MAX_PHOTOS })">
      <ClubPhotos :photos="club.photos" />
    </PageSection>
  </div>
</template>
