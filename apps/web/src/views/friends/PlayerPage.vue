<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { ApiError } from '@/api/client.ts';
import { playerApi } from '@/api/social.ts';
import LoadState from '@/components/LoadState.vue';
import Skel from '@/components/Skel.vue';
import FriendButtons from '@/components/social/FriendButtons.vue';
import PlayerActions from '@/components/social/PlayerActions.vue';
import UserAvatar from '@/components/UserAvatar.vue';
import { useAction } from '@/composables/useAction.ts';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';
import { useLive } from '@/composables/useLive.ts';
import { useSessionStore } from '@/stores/session.ts';

const props = defineProps<{ id: string }>();
const session = useSessionStore();
const router = useRouter();
const { t } = useI18n();
const { data: player, failed, load } = useKeyedLoad(() => props.id, playerApi.get);
const { pending, run } = useAction();
useLive('friends', () => void load());

const isMe = computed(() => props.id === session.user?.id);
async function change(action: 'unblock' | 'unfriend', done: string) {
  await run(() => playerApi[action](props.id), t(done));
  // Without our block they can be someone we cannot find.
  if (action === 'unblock' && (await isGone())) await router.replace({ name: 'friends' });
  else await load();
}
/** Asks itself: the live event reloads the page at the same time, so `failed` can be about that. */
const isGone = () =>
  playerApi.get(props.id).then(
    () => false,
    (error: unknown) => error instanceof ApiError && error.code === 'not_found',
  );
</script>

<template>
  <div class="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
    <LoadState v-if="!player" :failed="failed" @retry="load">
      <div class="flex items-center gap-5">
        <Skel width="96px" height="96px" class="shrink-0 rounded-full!" />
        <div class="grow">
          <h1><Skel width="min(9em, 100%)" /></h1>
          <p class="mt-2 text-lg"><Skel width="8em" /></p>
          <p class="mt-1"><Skel width="12em" /></p>
        </div>
      </div>
      <div class="mt-6 flex gap-2"><Skel width="140px" height="44px" /><Skel width="140px" height="44px" /></div>
    </LoadState>
    <template v-else>
      <div class="flex items-center gap-5">
        <UserAvatar :user="player" :size="96" />
        <div class="min-w-0 grow">
          <h1 class="wrap-anywhere">{{ player.firstName }} {{ player.lastName }}</h1>
          <p class="mt-2 text-lg font-semibold">
            {{ player.level === null ? $t('player.noLevel') : $t('player.level', { level: $n(player.level, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }) }}
            <template v-if="player.preferredSide"> · {{ $t(`side.${player.preferredSide}`) }}</template>
          </p>
          <p class="mt-1 text-muted">
            {{ $t('player.played', player.matchesPlayed) }}<template v-if="!isMe && player.matchesPlayed > 0">, {{ $t('player.together', player.matchesTogether) }}</template>
          </p>
        </div>
      </div>
      <div class="mt-6 flex flex-wrap items-center gap-2">
        <v-btn v-if="isMe" :to="{ name: 'profile' }" color="primary">{{ $t('home.edit') }}</v-btn>
        <template v-else-if="player.isBlocked">
          <p class="mr-2">{{ $t('player.isBlocked') }}</p>
          <v-btn variant="outlined" color="primary" :loading="pending" @click="change('unblock', 'player.unblocked')">{{ $t('friends.unblock') }}</v-btn>
        </template>
        <template v-else>
          <v-btn :to="{ name: 'message-player', params: { playerId: player.id } }" color="primary">{{ $t('player.message') }}</v-btn>
          <FriendButtons :player="player" @changed="load" />
          <PlayerActions :player-id="player.id" @blocked="load">
            <v-list-item v-if="player.relation === 'friend'" :title="$t('friends.remove')" @click="change('unfriend', 'friends.removed')" />
          </PlayerActions>
        </template>
      </div>
    </template>
  </div>
</template>
