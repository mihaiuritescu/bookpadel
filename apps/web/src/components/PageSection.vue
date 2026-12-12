<script setup lang="ts">
defineProps<{ title: string; hint?: string }>();
</script>

<template>
  <section>
    <div>
      <h2>{{ title }}</h2>
      <p v-if="hint" class="mt-2 text-muted">{{ hint }}</p>
    </div>
    <div class="min-w-0"><slot /></div>
  </section>
</template>

<style scoped>
section {
  display: grid;
  gap: 20px 40px;
}
section + section {
  margin-top: 36px;
  padding-top: 36px;
  border-top: 1px solid var(--color-line);
}
@media (min-width: 900px) {
  section {
    grid-template-columns: 1fr 2.4fr;
  }
}
</style>
