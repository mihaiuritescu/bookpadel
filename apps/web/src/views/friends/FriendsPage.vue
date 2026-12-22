<script setup lang="ts">
import type { PlayerCard } from '@bookpadel/shared';
import { mdiMagnify, mdiMessageOutline } from '@mdi/js';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { playerApi } from '@/api/social.ts';
import LoadState from '@/components/LoadState.vue';
import LoadStatus from '@/components/LoadStatus.vue';
import BentoTile from '@/components/ui/BentoTile.vue';
import StatusPill from '@/components/ui/StatusPill.vue';
import Skel from '@/components/Skel.vue';
import FriendButtons from '@/components/social/FriendButtons.vue';
import PlayerLine from '@/components/social/PlayerLine.vue';
import { useAction } from '@/composables/useAction.ts';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';
import { useLive } from '@/composables/useLive.ts';

const { t } = useI18n();
const { data, failed, load } = useKeyedLoad(() => 'friends', playerApi.friends);
const { pending, run } = useAction();

const query = ref('');
const isSearch = computed(() => query.value.trim().length >= 2);
const results = ref<PlayerCard[]>();
const searchState = ref<'ready' | 'loading' | 'failed'>('ready');
let timer: ReturnType<typeof setTimeout>;
let latest = 0;

async function search() {
  const mine = ++latest;
  searchState.value = 'loading';
  try {
    const found = await playerApi.search(query.value.trim());
    if (mine !== latest) return;
    results.value = found;
    searchState.value = 'ready';
  } catch {
    if (mine !== latest) return;
    results.value = undefined;
    searchState.value = 'failed';
  }
}
watch(query, () => {
  clearTimeout(timer);
  latest++;
  if (isSearch.value) {
    searchState.value = 'loading';
    timer = setTimeout(search, 300);
  } else results.value = undefined;
});

function refresh() {
  void load();
  if (isSearch.value) void search();
}
useLive('friends', refresh);
useLive('resync', refresh);

const groups = computed(() => {
  const { received, friends, sent } = data.value ?? { received: [], friends: [], sent: [] };
  return (
    [
      { key: 'received', players: received },
      { key: 'list', players: friends },
      { key: 'sent', players: sent },
    ] as const
  ).filter((group) => group.key === 'list' || group.players.length > 0);
});
async function unblock(id: string) {
  if (await run(() => playerApi.unblock(id), t('player.unblocked'))) await load();
}
</script>

<template>
  <div class="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
    <h1>{{ $t('titles.friends') }}</h1>
    <v-text-field v-model="query" :label="$t('friends.search')" :prepend-inner-icon="mdiMagnify" type="search" hide-details class="mt-5" />

    <BentoTile v-if="isSearch" as="section" class="mt-5">
      <LoadStatus :busy="searchState === 'loading'" />
      <LoadState v-if="!results" :failed="searchState === 'failed'" @retry="search"><PlayerLine v-for="row in 4" :key="row" :player="null" /></LoadState>
      <p v-else-if="results.length === 0" class="text-muted">{{ $t('invite.noResults') }}</p>
      <ul v-else :class="{ stale: searchState === 'loading' }">
        <li v-for="player in results" :key="player.id">
          <PlayerLine :player="player" :note="player.relation === 'friend' ? $t('friends.friend') : undefined">
            <FriendButtons :player="player" @changed="refresh" />
          </PlayerLine>
        </li>
      </ul>
    </BentoTile>
    <LoadState v-else-if="!data" :failed="failed" class="mt-6" @retry="load">
      <BentoTile as="section">
        <h2 class="mb-2"><Skel width="5em" /></h2>
        <PlayerLine v-for="row in 5" :key="row" :player="null" />
      </BentoTile>
    </LoadState>
    <div v-else class="bento mt-6">
      <BentoTile v-for="group in groups" :key="group.key" as="section" :tone="group.key === 'received' ? 'ball' : 'default'" :class="group.key">
        <h2 class="heading">
          {{ $t(`friends.${group.key}`) }}
          <StatusPill v-if="group.key !== 'sent' && group.players.length > 0" :tone="group.key === 'received' ? 'neutral' : 'brand'">{{ group.players.length }}</StatusPill>
        </h2>
        <p v-if="group.players.length === 0" class="text-muted">{{ $t('friends.empty') }}</p>
        <ul>
          <li v-for="player in group.players" :key="player.id">
            <PlayerLine :player="player">
              <v-btn
                v-if="group.key === 'list'"
                :to="{ name: 'message-player', params: { playerId: player.id } }"
                :icon="mdiMessageOutline"
                variant="text"
                color="primary"
                :aria-label="`${$t('player.message')}: ${player.firstName} ${player.lastName}`"
              />
              <FriendButtons v-else :player="player" @changed="refresh" />
            </PlayerLine>
          </li>
        </ul>
      </BentoTile>
      <BentoTile v-if="data.blocked.length > 0" as="section" class="blocked">
        <h2 class="heading">{{ $t('friends.blocked') }}</h2>
        <ul>
          <li v-for="player in data.blocked" :key="player.id">
            <PlayerLine :player="player">
              <v-btn variant="text" :disabled="pending" @click="unblock(player.id)">{{ $t('friends.unblock') }}</v-btn>
            </PlayerLine>
          </li>
        </ul>
      </BentoTile>
    </div>
  </div>
</template>

<style scoped>
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.bento {
  display: grid;
  gap: 16px;
}
.heading {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}
/* The requests are the only thing waiting for an answer, so they come first and across the top. */
.received {
  order: -1;
}
@media (min-width: 900px) {
  .bento {
    grid-template-columns: 1fr 1fr;
    align-items: start;
  }
  .received,
  .list {
    grid-column: 1 / -1;
  }
}
/* A lime tile: the buttons inside follow its colours, the theme's accent would vanish. */
.received :deep(.v-btn--variant-flat),
.received :deep(.v-btn--variant-outlined) {
  background: var(--c-on-ball);
  color: var(--c-ball);
}
/* In dark the brand colour is the tile's own lime: an avatar without a photo would vanish. */
.received :deep(.rounded-full:not(:has(img))) {
  background: var(--c-on-ball);
  color: var(--c-ball);
}
.received :deep(.v-btn--variant-text) {
  color: inherit;
}
.received :deep(.text-muted),
.received :deep(.text-sm) {
  color: inherit;
  opacity: 0.8;
}
</style>
