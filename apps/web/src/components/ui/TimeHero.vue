<script setup lang="ts">
// The hour as the hero of a screen, with the day or the court under it.
defineProps<{ time: string; caption?: string }>();
</script>

<template>
  <div class="hero">
    <p class="time">{{ time }}</p>
    <p v-if="caption" class="caption">{{ caption }}</p>
  </div>
</template>

<style scoped>
.time {
  font-size: clamp(3.5rem, 2rem + 8vw, 6.5rem);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.05em;
  line-height: 0.95;
}
.caption {
  margin-top: 8px;
  color: inherit;
  font-size: 1.125rem;
  font-weight: 600;
  opacity: 0.8;
}
.caption::first-letter {
  text-transform: uppercase;
}
</style>
