<script setup lang="ts">
import CourtDrawing from '@/components/CourtDrawing.vue';
</script>

<template>
  <div class="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
    <div class="grid items-end gap-x-12 gap-y-6 md:grid-cols-[3fr_2fr]">
      <h1 class="hero">{{ $t('landing.title') }}</h1>
      <div>
        <p class="text-lg">{{ $t('landing.lead') }}</p>
        <div class="mt-5 flex flex-wrap gap-3">
          <v-btn :to="{ name: 'clubs' }" color="secondary" size="large">{{ $t('landing.cta') }}</v-btn>
          <v-btn :to="{ name: 'register', query: { type: 'club' } }" variant="outlined" color="primary" size="large">
            {{ $t('landing.clubCta') }}
          </v-btn>
        </div>
      </div>
    </div>
    <CourtDrawing class="mt-10" />
    <div class="mt-10 grid gap-8 sm:grid-cols-2 sm:gap-12">
      <section>
        <h2>{{ $t('landing.playersTitle') }}</h2>
        <p class="mt-2 max-w-prose text-muted">{{ $t('landing.playersText') }}</p>
      </section>
      <section>
        <h2>{{ $t('landing.clubsTitle') }}</h2>
        <p class="mt-2 max-w-prose text-muted">{{ $t('landing.clubsText') }}</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.hero {
  font-size: clamp(2.25rem, 1.4rem + 3.6vw, 4rem);
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.03em;
}
</style>
