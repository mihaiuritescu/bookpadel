<script setup lang="ts">
import { IMAGE_MAX_BYTES, IMAGE_MIME_TYPES, MAX_PHOTOS, type ClubDetails } from '@bookpadel/shared';
import { useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { ApiError } from '@/api/client.ts';
import { clubApi } from '@/api/clubs.ts';
import { useAction } from '@/composables/useAction.ts';
import { resizeImage } from '@/images/resizeImage.ts';
import { useClubStore } from '@/stores/club.ts';

defineProps<{ photos: ClubDetails['photos'] }>();
const store = useClubStore();
const input = useTemplateRef('input');
const { t } = useI18n();
const { pending, run } = useAction();

function upload(event: Event) {
  const field = event.target as HTMLInputElement;
  const file = field.files?.[0];
  field.value = '';
  if (!file) return;
  void run(async () => {
    const image = await resizeImage(file, 'club');
    if (image.size > IMAGE_MAX_BYTES) throw new ApiError('image_too_large');
    await store.apply(clubApi.addPhoto(image));
  }, t('club.details.photoAdded'));
}
</script>

<template>
  <ul v-if="photos.length > 0" class="mb-5 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2">
    <li v-for="(photo, index) in photos" :key="photo.id">
      <img :src="photo.url" :alt="$t('club.details.photoAlt', { n: index + 1 })" loading="lazy" class="photo" />
      <div class="flex min-h-11 flex-wrap items-center justify-between">
        <strong v-if="index === 0" class="text-sm">{{ $t('club.details.cover') }}</strong>
        <v-btn
          v-else
          variant="text"
          color="primary"
          class="-ml-4"
          :disabled="pending"
          @click="run(() => store.apply(clubApi.makeCover(photo.id)), $t('club.details.coverChanged'))"
        >
          {{ $t('club.details.makeCover') }}
        </v-btn>
        <v-btn
          variant="text"
          :disabled="pending"
          @click="run(() => store.apply(clubApi.removePhoto(photo.id)), $t('club.details.photoRemoved'))"
        >
          {{ $t('common.remove') }}
        </v-btn>
      </div>
    </li>
  </ul>
  <input ref="input" type="file" hidden :accept="IMAGE_MIME_TYPES.join(',')" data-testid="photo-input" @change="upload" />
  <v-btn v-if="photos.length < MAX_PHOTOS" variant="outlined" color="primary" :loading="pending" @click="input?.click()">
    {{ $t('club.details.addPhoto') }}
  </v-btn>
  <p class="mt-2 text-sm text-muted">{{ $t('profile.photoHint') }}</p>
</template>

<style scoped>
.photo {
  display: block;
  width: 100%;
  aspect-ratio: 3 / 2;
  border-radius: var(--radius-xs);
  object-fit: cover;
}
</style>
