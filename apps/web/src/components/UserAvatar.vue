<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{
  user: { firstName: string; lastName: string; avatarUrl: string | null };
  size: number;
}>();
const initials = computed(() => (props.user.firstName.charAt(0) + props.user.lastName.charAt(0)).toUpperCase());
</script>

<template>
  <span
    class="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-court font-bold text-white"
    :style="{ width: `${size}px`, height: `${size}px`, fontSize: `${size * 0.38}px` }"
    aria-hidden="true"
  >
    <img v-if="user.avatarUrl" :src="user.avatarUrl" alt="" class="h-full w-full object-cover" />
    <template v-else>{{ initials }}</template>
  </span>
</template>
