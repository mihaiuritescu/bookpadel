<script setup lang="ts">
import Skel from './Skel.vue';

defineProps<{ rows: number }>();
</script>

<template>
  <div v-for="row in rows" :key="row" class="border-0 border-b border-solid border-line px-1 py-3.5">
    <strong class="block"><Skel :width="`${[38, 52, 30][row % 3]}%`" /></strong>
    <span class="block"><Skel :width="`${[60, 44, 70][row % 3]}%`" /></span>
  </div>
</template>
