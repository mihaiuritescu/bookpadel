<script setup lang="ts">
import { mdiHeart, mdiHeartOutline } from '@mdi/js';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { bookingApi } from '@/api/bookings.ts';
import { useAction } from '@/composables/useAction.ts';
import { useSessionStore } from '@/stores/session.ts';

/** Only players have favourites; for everyone else this shows nothing. */
const props = defineProps<{ club: { id: string; name: string; isFavourite: boolean } }>();
const emit = defineEmits<{ changed: [isFavourite: boolean] }>();
const { t } = useI18n();
const session = useSessionStore();
const { pending, run } = useAction();

const isPlayer = computed(() => session.user?.role === 'player');

async function toggle() {
  const next = !props.club.isFavourite;
  const done = t(next ? 'favourites.added' : 'favourites.removed', { club: props.club.name });
  if (await run(() => bookingApi.setFavourite(props.club.id, next), done)) emit('changed', next);
}
</script>

<template>
  <v-btn
    v-if="isPlayer"
    :icon="club.isFavourite ? mdiHeart : mdiHeartOutline"
    :color="club.isFavourite ? 'error' : undefined"
    variant="text"
    :class="{ fav: club.isFavourite }"
    :loading="pending"
    :aria-label="$t('favourites.label', { club: club.name })"
    :aria-pressed="club.isFavourite"
    @click="toggle"
  />
</template>

<style>
@media (prefers-reduced-motion: no-preference) {
  .v-btn.fav .v-icon {
    animation: heart-pop var(--motion-slow) cubic-bezier(0.34, 1.56, 0.64, 1);
  }
  @keyframes heart-pop {
    from {
      transform: scale(0.5);
    }
    60% {
      transform: scale(1.3);
    }
  }
}
</style>
