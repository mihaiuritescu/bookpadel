<script setup lang="ts">
import { IMAGE_MAX_BYTES, IMAGE_MIME_TYPES, type CurrentUser } from '@bookpadel/shared';
import { useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { ApiError } from '@/api/client.ts';
import { useAction } from '@/composables/useAction.ts';
import { resizeImage } from '@/images/resizeImage.ts';
import { useSessionStore } from '@/stores/session.ts';
import UserAvatar from './UserAvatar.vue';

defineProps<{ user: CurrentUser }>();
const session = useSessionStore();
const { t } = useI18n();
const input = useTemplateRef('input');
const { pending, run } = useAction();

function upload(event: Event) {
  const field = event.target as HTMLInputElement;
  const file = field.files?.[0];
  field.value = ''; // Lets the same file be picked again after an error.
  if (!file) return;
  void run(async () => {
    const image = await resizeImage(file, 'avatar');
    if (image.size > IMAGE_MAX_BYTES) throw new ApiError('image_too_large');
    await session.uploadAvatar(image);
  }, t('profile.photoSaved'));
}
</script>

<template>
  <div class="flex items-center gap-5">
    <UserAvatar :user="user" :size="88" />
    <div>
      <input ref="input" type="file" hidden :accept="IMAGE_MIME_TYPES.join(',')" data-testid="avatar-input" @change="upload" />
      <div class="flex flex-wrap gap-2">
        <v-btn variant="outlined" color="primary" :loading="pending" @click="input?.click()">
          {{ $t(user.avatarUrl ? 'profile.changePhoto' : 'profile.uploadPhoto') }}
        </v-btn>
        <v-btn
          v-if="user.avatarUrl"
          variant="text"
          :disabled="pending"
          @click="run(session.removeAvatar, $t('profile.photoRemoved'))"
        >
          {{ $t('profile.removePhoto') }}
        </v-btn>
      </div>
      <p class="mt-2 text-sm text-muted">{{ $t('profile.photoHint') }}</p>
    </div>
  </div>
</template>
