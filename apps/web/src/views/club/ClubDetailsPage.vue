<script setup lang="ts">
import { COUNTIES, MAX_PHOTOS, type ClubDetails, type ClubProfileInput } from '@bookpadel/shared';
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { clubApi } from '@/api/clubs.ts';
import ClubLocation from '@/components/club/ClubLocation.vue';
import ClubPhotos from '@/components/club/ClubPhotos.vue';
import ClubProfileForm from '@/components/club/ClubProfileForm.vue';
import PageSection from '@/components/PageSection.vue';
import StatusPill from '@/components/ui/StatusPill.vue';
import { useClubStore } from '@/stores/club.ts';
import { useToastStore } from '@/stores/toast.ts';

defineProps<{ club: ClubDetails }>();
const store = useClubStore();
const toast = useToastStore();
const { t } = useI18n();

// The details show first and become a form when asked. The photos stay as they are: each change is saved at once.
const isEditing = ref(false);

async function save(input: ClubProfileInput) {
  await store.apply(clubApi.saveProfile(input));
  toast.show(t('common.saved'));
  isEditing.value = false;
}
</script>

<template>
  <div>
    <PageSection :title="$t('club.tabs.details')">
      <template v-if="!isEditing">
        <dl class="facts">
          <div class="full"><dt>{{ $t('club.details.name') }}</dt><dd class="wrap-anywhere">{{ club.name }}</dd></div>
          <div class="full">
            <dt>{{ $t('club.details.address') }}</dt>
            <dd class="wrap-anywhere">{{ club.address }}, {{ club.city }}, {{ COUNTIES[club.county] }}</dd>
          </div>
          <div>
            <dt>{{ $t('club.details.phone') }}</dt>
            <dd class="wrap-anywhere">{{ club.phone }}</dd>
          </div>
          <div v-if="club.website">
            <dt>{{ $t('club.details.website') }}</dt>
            <dd class="wrap-anywhere"><a :href="club.website" target="_blank" rel="noopener noreferrer nofollow" class="link">{{ club.website }}</a></dd>
          </div>
          <div v-if="club.description" class="full">
            <dt>{{ $t('club.details.description') }}</dt>
            <dd class="description wrap-anywhere">{{ club.description }}</dd>
          </div>
          <div v-if="club.amenities.length > 0" class="full">
            <dt>{{ $t('club.details.amenities') }}</dt>
            <dd class="mt-1 flex flex-wrap gap-2">
              <StatusPill v-for="amenity in club.amenities" :key="amenity">{{ $t(`amenities.${amenity}`) }}</StatusPill>
            </dd>
          </div>
        </dl>
        <v-btn variant="outlined" color="primary" class="mt-6" @click="isEditing = true">{{ $t('common.edit') }}</v-btn>
      </template>
      <ClubProfileForm v-else :club="club" :submit-label="$t('common.save')" :save="save">
        <template #actions="{ pending }">
          <v-btn variant="text" size="large" :disabled="pending" @click="isEditing = false">{{ $t('common.cancel') }}</v-btn>
        </template>
      </ClubProfileForm>
    </PageSection>
    <PageSection :title="$t('club.details.location')" :hint="$t('club.details.locationHint')">
      <ClubLocation :club="club" />
    </PageSection>
    <PageSection :title="$t('club.details.photos')" :hint="$t('club.details.photosHint', { max: MAX_PHOTOS })">
      <ClubPhotos :photos="club.photos" />
    </PageSection>
  </div>
</template>

<style scoped>
.facts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px 24px;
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
  font-size: 1.0625rem;
  font-weight: 600;
}
.description {
  font-weight: 400 !important;
  white-space: pre-line;
}
</style>
