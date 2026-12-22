<script setup lang="ts">
// A doubles court to scale: 20 x 10 m, service lines 6.95 m from the net.
// "Left" and "right" are each pair's own, facing the net.
const players = [
  { name: 'Ana', level: 3.5, side: 'left', x: 62, y: 27 },
  { name: 'Vlad', level: 4, side: 'right', x: 62, y: 73 },
  { name: 'Ioana', level: 3, side: 'right', x: 138, y: 27 },
  { name: 'Ștefan', level: 4, side: 'left', x: 138, y: 73 },
] as const;
</script>

<template>
  <svg viewBox="-4 -4 208 108" role="img" :aria-label="$t('landing.courtAlt')" class="block w-full">
    <rect x="-3" y="-3" width="206" height="106" rx="3" fill="var(--c-court-deep)" />
    <rect width="200" height="100" fill="var(--c-court-surface)" />
    <path d="M30.5 0V100M169.5 0V100M28.5 50H171.5" stroke="var(--c-court-line)" stroke-width="0.8" fill="none" />
    <path d="M100 -3V103" stroke="var(--c-court-line)" stroke-width="1.6" stroke-dasharray="1.6 1" />
    <g v-for="player in players" :key="player.name" :transform="`translate(${player.x} ${player.y})`">
      <circle cy="-5" r="5" fill="var(--c-court-line)" />
      <text y="7.5" class="name">{{ player.name }}</text>
      <text y="14" class="detail">{{ $n(player.level, { minimumFractionDigits: 1 }) }} · {{ $t(`side.${player.side}`) }}</text>
    </g>
    <circle class="ball" r="2.4" fill="var(--c-ball)" />
  </svg>
</template>

<style scoped>
text {
  fill: var(--c-court-line);
  text-anchor: middle;
}
.name {
  font-size: 6.5px;
  font-weight: 700;
}
.detail {
  font-size: 5px;
}
.ball {
  transform: translate(112px, 38px);
}
@media (prefers-reduced-motion: no-preference) {
  .ball {
    animation: rally 5s ease-in-out infinite;
  }
}
@keyframes rally {
  0%,
  100% {
    transform: translate(73px, 22px);
  }
  25% {
    transform: translate(128px, 68px);
  }
  50% {
    transform: translate(73px, 68px);
  }
  75% {
    transform: translate(128px, 22px);
  }
}
</style>
