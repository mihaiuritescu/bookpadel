<script setup lang="ts">
// One placeholder bar. Inside the same heading or paragraph as the real text it
// takes exactly one line of it, so nothing moves when the text arrives.
defineProps<{ width?: string; height?: string }>();
</script>

<template>
  <span class="skel" :style="{ width: width ?? '100%', height }" />
</template>
