<script setup lang="ts">
import { computed } from 'vue';
import UserAvatar from '../UserAvatar.vue';

type Person = { firstName: string; lastName: string; avatarUrl: string | null };
// `free` is the number of places still open, drawn as empty rings after the players.
const props = withDefaults(defineProps<{ users: Person[]; free?: number; size?: number; max?: number }>(), { free: 0, size: 36, max: 4 });
const shown = computed(() => props.users.slice(0, props.max));
const more = computed(() => props.users.length - shown.value.length);
</script>

<template>
  <span class="stack" :style="{ '--size': `${size}px` }">
    <UserAvatar v-for="(user, index) in shown" :key="index" :user="user" :size="size" class="item" />
    <span v-if="more > 0" class="item more" aria-hidden="true">+{{ more }}</span>
    <span v-for="n in free" :key="`free-${n}`" class="item free" aria-hidden="true" />
  </span>
</template>

<style scoped>
.stack {
  display: inline-flex;
}
.item {
  box-sizing: border-box;
  box-shadow: 0 0 0 2px var(--c-surface);
}
.item + .item {
  margin-inline-start: calc(var(--size) * -0.28);
}
.more,
.free {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--size);
  height: var(--size);
  border-radius: 50%;
  font-size: calc(var(--size) * 0.36);
  font-weight: 700;
}
.more {
  background: var(--c-surface-strong);
  color: var(--c-text);
}
.free {
  border: 2px dashed var(--c-line-strong);
  background: var(--c-surface);
}
</style>
