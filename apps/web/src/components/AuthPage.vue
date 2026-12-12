<script setup lang="ts">
defineProps<{ title: string; lead?: string }>();
</script>

<template>
  <div class="mx-auto w-full max-w-md px-4 py-10 sm:py-16">
    <h1>{{ title }}</h1>
    <p v-if="lead" class="mt-3 text-muted">{{ lead }}</p>
    <div class="mt-7"><slot /></div>
  </div>
</template>
