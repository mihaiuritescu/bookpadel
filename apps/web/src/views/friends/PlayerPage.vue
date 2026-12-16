<script setup lang="ts">
import { mdiDotsHorizontal } from '@mdi/js';
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { ApiError } from '@/api/client.ts';
import { playerApi } from '@/api/social.ts';
import LoadState from '@/components/LoadState.vue';
import Skel from '@/components/Skel.vue';
import FriendButtons from '@/components/social/FriendButtons.vue';
import ReportDialog from '@/components/social/ReportDialog.vue';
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
const dialog = ref<'block' | 'report' | null>(null);
const dialogOpen = computed({
  get: () => dialog.value !== null,
  set: (open) => {
    if (!open) dialog.value = null;
  },
});
async function change(action: 'block' | 'unblock' | 'unfriend', done: string) {
  await run(() => playerApi[action](props.id), t(done));
  dialog.value = null;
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
            {{ player.level === null ? $t('player.noLevel') : $t('player.level', { level: $n(player.level, { minimumFractionDigits: 1 }) }) }}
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
          <v-menu>
            <template #activator="{ props: menu }">
              <v-btn v-bind="menu" :icon="mdiDotsHorizontal" variant="text" :aria-label="$t('player.more')" />
            </template>
            <v-list>
              <v-list-item v-if="player.relation === 'friend'" :title="$t('friends.remove')" @click="change('unfriend', 'friends.removed')" />
              <v-list-item :title="$t('player.block')" @click="dialog = 'block'" />
              <v-list-item :title="$t('player.report')" @click="dialog = 'report'" />
            </v-list>
          </v-menu>
        </template>
      </div>
      <v-dialog v-model="dialogOpen" max-width="480" scrollable>
        <ReportDialog v-if="dialog === 'report'" :player-id="player.id" @close="dialog = null" />
        <v-card v-else-if="dialog === 'block'" :title="$t('player.blockTitle')" :text="$t('player.blockText')">
          <v-card-actions>
            <v-spacer />
            <v-btn variant="text" @click="dialog = null">{{ $t('common.cancel') }}</v-btn>
            <v-btn variant="flat" color="error" :loading="pending" @click="change('block', 'player.blocked')">{{ $t('player.block') }}</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>
    </template>
  </div>
</template>
