<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';

// The page people are on stays until the next one is ready; this shows it is coming.
const router = useRouter();
const pending = ref(true);
router.beforeEach(() => {
  pending.value = true;
});
router.afterEach(() => {
  pending.value = false;
});
router.onError(() => {
  pending.value = false;
});
</script>

<template>
  <div v-if="pending" class="bar" aria-hidden="true" />
</template>

<style scoped>
.bar {
  position: fixed;
  inset: 0 0 auto;
  z-index: 20;
  height: 3px;
  background: var(--color-turf);
  transform-origin: left;
  animation: advance 8s cubic-bezier(0.1, 0.7, 0.3, 1) 200ms both;
}
@keyframes advance {
  from {
    transform: scaleX(0);
  }
  to {
    transform: scaleX(0.95);
  }
}
</style>
