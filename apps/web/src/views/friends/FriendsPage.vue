<script setup lang="ts">
import type { PlayerCard } from '@bookpadel/shared';
import { mdiMagnify, mdiMessageOutline } from '@mdi/js';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { playerApi } from '@/api/social.ts';
import LoadState from '@/components/LoadState.vue';
import LoadStatus from '@/components/LoadStatus.vue';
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
  <div class="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
    <h1>{{ $t('titles.friends') }}</h1>
    <v-text-field v-model="query" :label="$t('friends.search')" :prepend-inner-icon="mdiMagnify" type="search" hide-details class="mt-5" />

    <div v-if="isSearch" class="mt-5">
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
    </div>
    <LoadState v-else-if="!data" :failed="failed" class="mt-7" @retry="load">
      <h2 class="mb-2"><Skel width="5em" /></h2>
      <PlayerLine v-for="row in 5" :key="row" :player="null" />
    </LoadState>
    <template v-else>
      <section v-for="group in groups" :key="group.key" class="mt-7">
        <h2 class="mb-2">{{ $t(`friends.${group.key}`) }}</h2>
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
      </section>
      <section v-if="data.blocked.length > 0" class="mt-7">
        <h2 class="mb-2">{{ $t('friends.blocked') }}</h2>
        <ul>
          <li v-for="player in data.blocked" :key="player.id">
            <PlayerLine :player="player">
              <v-btn variant="text" :disabled="pending" @click="unblock(player.id)">{{ $t('friends.unblock') }}</v-btn>
            </PlayerLine>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>

<style scoped>
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
