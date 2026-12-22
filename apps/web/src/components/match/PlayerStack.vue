<script setup lang="ts">
import type { Match } from '@bookpadel/shared';
import { computed } from 'vue';
import { usePersonName } from '@/composables/usePersonName.ts';
import UserAvatar from '@/components/UserAvatar.vue';

const props = defineProps<{ match: Match }>();
const { nameOr } = usePersonName();
const people = computed(() =>
  props.match.players
    .filter((entry) => entry.status === 'joined')
    .map((entry) => ({
      id: entry.id,
      firstName: entry.player?.firstName ?? entry.guestName ?? '',
      lastName: entry.player?.lastName ?? '',
      avatarUrl: entry.player?.avatarUrl ?? null,
    })),
);
</script>

<template>
  <span class="stack">
    <span class="flex" aria-hidden="true">
      <UserAvatar v-for="person in people" :key="person.id" :user="person" :size="28" class="item" />
      <span v-for="spot in match.freeSpots" :key="spot" class="item free" />
    </span>
    <span class="visually-hidden">{{ people.map((person) => nameOr(person.firstName)).join(', ') }}.</span>
    <span class="text-sm text-muted">{{ $t('match.freeSpots', match.freeSpots) }}</span>
  </span>
</template>

<style scoped>
.stack {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 32px;
}
.item {
  margin-left: -6px;
  box-shadow: 0 0 0 2px var(--c-surface);
}
.item:first-child {
  margin-left: 0;
}
.item:not(.free) {
  position: relative;
  z-index: 1;
}
.free {
  width: 28px;
  height: 28px;
  border: 2px dashed var(--c-line-strong);
  border-radius: 50%;
  background: var(--c-surface);
}
</style>
