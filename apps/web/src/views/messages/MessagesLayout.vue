<script setup lang="ts">
import { onBeforeUnmount } from 'vue';
import { useRoute } from 'vue-router';
import { chatApi } from '@/api/social.ts';
import LoadState from '@/components/LoadState.vue';
import ConversationList from '@/components/social/ConversationList.vue';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';
import { useLive } from '@/composables/useLive.ts';

const route = useRoute();
const { data: conversations, failed, load } = useKeyedLoad(() => 'all', chatApi.list);

// Several messages at once only need one new list.
let timer: ReturnType<typeof setTimeout>;
function refresh() {
  clearTimeout(timer);
  timer = setTimeout(load, 200);
}
onBeforeUnmount(() => clearTimeout(timer));
useLive('message', refresh);
useLive('conversation', refresh);
useLive('match', refresh);
useLive('resync', refresh);
</script>

<template>
  <!-- Two columns on large screens; on phones either the list or one conversation. -->
  <div class="layout" :class="{ open: route.meta.isChat }">
    <aside>
      <h1>{{ $t('titles.messages') }}</h1>
      <LoadState v-if="!conversations" :failed="failed" @retry="load"><ConversationList /></LoadState>
      <div v-else-if="conversations.length === 0" class="px-3">
        <p class="text-muted">{{ $t('messages.empty') }}</p>
        <v-btn :to="{ name: 'friends' }" color="primary" class="mt-4">{{ $t('messages.findPlayers') }}</v-btn>
      </div>
      <ConversationList v-else :conversations="conversations" />
    </aside>
    <section><RouterView :key="String(route.params.id ?? route.params.playerId ?? '')" /></section>
  </div>
</template>

<style scoped>
.layout {
  width: 100%;
  max-width: 72rem;
  margin: 0 auto;
}
aside {
  padding: 32px 4px 24px;
}
aside h1 {
  padding: 0 12px 12px;
}
section {
  min-width: 0;
}
.layout:not(.open) section,
.layout.open aside {
  display: none;
}
@media (min-width: 900px) {
  .layout {
    display: grid;
    grid-template-columns: 340px 1fr;
    height: calc(100dvh - 65px);
  }
  aside {
    overflow-y: auto;
    padding: 24px 12px;
    border-right: 1px solid var(--color-line);
  }
  .layout:not(.open) section,
  .layout.open aside {
    display: block;
  }
  section {
    overflow: hidden;
  }
}
</style>
