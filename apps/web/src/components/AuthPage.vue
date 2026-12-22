<script setup lang="ts">
import BentoTile from './ui/BentoTile.vue';
import CourtArt from './ui/CourtArt.vue';

defineProps<{ title: string; lead?: string }>();
</script>

<template>
  <div class="page">
    <!-- Only decoration, and only where there is room for it. -->
    <BentoTile tone="brand" class="aside" aria-hidden="true">
      <p class="tagline">{{ $t('landing.title') }}</p>
      <CourtArt class="art" />
    </BentoTile>
    <BentoTile as="section" class="card">
      <h1>{{ title }}</h1>
      <p v-if="lead" class="mt-3 text-muted">{{ lead }}</p>
      <div class="mt-7"><slot /></div>
    </BentoTile>
  </div>
</template>

<style scoped>
.page {
  display: grid;
  width: 100%;
  max-width: 64rem;
  margin-inline: auto;
  padding: 24px 16px 40px;
}
.aside {
  display: none;
}
.card {
  width: 100%;
  max-width: 30rem;
  margin-inline: auto;
  padding: clamp(24px, 5vw, 36px);
}
@media (min-width: 960px) {
  .page {
    grid-template-columns: 1fr 30rem;
    gap: 16px;
    align-items: start;
    padding-block: 48px;
  }
  .aside {
    position: sticky;
    top: 96px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 32px;
    min-height: 26rem;
    padding: 36px;
  }
}
.tagline {
  max-width: 14em;
  font-size: clamp(1.75rem, 1.2rem + 1.6vw, 2.5rem);
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.05;
}
.art {
  opacity: 0.6;
}
</style>
