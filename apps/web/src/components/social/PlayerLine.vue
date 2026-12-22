<script setup lang="ts">
import type { PlayerSummary } from '@bookpadel/shared';
import { RouterLink } from 'vue-router';
import Skel from '@/components/Skel.vue';
import UserAvatar from '@/components/UserAvatar.vue';
import { usePersonName } from '@/composables/usePersonName.ts';

const { isDeleted, fullNameOf } = usePersonName();
defineProps<{
  /** Null shows a placeholder of the same size. */
  player: PlayerSummary | null;
  note?: string;
}>();
</script>

<template>
  <div class="line">
    <component
      :is="player && !isDeleted(player) ? RouterLink : 'div'"
      v-bind="player && !isDeleted(player) ? { to: { name: 'player', params: { id: player.id } } } : {}"
      class="who"
    >
      <UserAvatar v-if="player" :user="player" :size="44" />
      <Skel v-else width="44px" height="44px" class="shrink-0 rounded-full!" />
      <span class="min-w-0">
        <strong class="block wrap-anywhere">
          <template v-if="player">{{ fullNameOf(player) }}</template>
          <Skel v-else width="9em" />
        </strong>
        <span class="block text-sm text-muted">
          <template v-if="player && isDeleted(player)">{{ note }}</template>
          <template v-else-if="player">
            {{ player.level === null ? $t('player.noLevel') : $t('player.level', { level: $n(player.level, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }) }}
            <template v-if="player.preferredSide"> · {{ $t(`side.${player.preferredSide}`) }}</template>
            <template v-if="note"> · {{ note }}</template>
          </template>
          <Skel v-else width="7em" />
        </span>
      </span>
    </component>
    <div class="actions"><slot /></div>
  </div>
</template>

<style scoped>
.line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
  padding-block: 8px;
}
.who {
  display: flex;
  flex: 1 1 180px;
  align-items: center;
  gap: 12px;
  min-width: 0;
  color: inherit;
  text-decoration: none;
}
a.who:hover strong {
  text-decoration: underline;
}
a.who:focus-visible {
  border-radius: var(--radius-xs);
  outline: 3px solid var(--c-focus);
  outline-offset: 3px;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
</style>
