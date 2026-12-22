<script setup lang="ts">
// Court lines as a decoration: no players, no text. It takes the colour of its surroundings.
withDefaults(defineProps<{ variant?: 'full' | 'half' }>(), { variant: 'full' });
</script>

<template>
  <svg :viewBox="variant === 'full' ? '0 0 200 100' : '0 0 100 100'" aria-hidden="true" focusable="false" class="art">
    <g fill="none" stroke="currentColor" stroke-width="0.8">
      <template v-if="variant === 'full'">
        <rect x="1" y="1" width="198" height="98" />
        <path d="M30.5 1V99M169.5 1V99M30.5 50H169.5M100 1V99" />
      </template>
      <template v-else>
        <rect x="1" y="1" width="98" height="98" />
        <path d="M1 30H99M50 30V99" />
      </template>
    </g>
  </svg>
</template>

<style scoped>
.art {
  display: block;
  width: 100%;
  color: currentColor;
  opacity: 0.35;
}
</style>
