<script setup lang="ts">
import BentoTile from '@/components/ui/BentoTile.vue';

defineProps<{ title: string; hint?: string }>();
</script>

<template>
  <BentoTile as="section" class="section">
    <div>
      <h2>{{ title }}</h2>
      <p v-if="hint" class="mt-2 text-muted">{{ hint }}</p>
    </div>
    <div class="min-w-0"><slot /></div>
  </BentoTile>
</template>

<style scoped>
.section {
  display: grid;
  gap: 20px 40px;
  padding: clamp(20px, 3vw, 28px);
  border-radius: var(--radius-xl);
}
.section + .section {
  margin-top: 16px;
}
@media (min-width: 900px) {
  .section {
    grid-template-columns: 1fr 2.4fr;
  }
}
</style>
