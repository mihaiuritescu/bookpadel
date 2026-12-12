<script setup lang="ts">
import { formatTime, priceBlocks, WEEKDAYS, type OpeningInterval, type PriceRule } from '@bookpadel/shared';
import { computed } from 'vue';
import { useFormat } from '@/composables/useFormat.ts';

const props = defineProps<{ hours: OpeningInterval[]; rules: PriceRule[]; courtId: string | null }>();
const { weekday } = useFormat();

const HOUR_PX = 26;
// Light to dark: the darker, the more expensive. Text stays readable on each.
const SHADES = [
  { background: '#cfe6da', color: '#083725' },
  { background: '#93c8ad', color: '#083725' },
  { background: '#2f7f5b', color: '#ffffff' },
  { background: '#0d5238', color: '#ffffff' },
  { background: '#052a1c', color: '#ffffff' },
];

const blocks = computed(() => priceBlocks(props.hours, props.rules, props.courtId));
// Whole hours around everything that is open.
const from = computed(() => Math.floor(Math.min(...blocks.value.map((block) => block.start)) / 60));
const to = computed(() => Math.ceil(Math.max(...blocks.value.map((block) => block.end)) / 60));
const ticks = computed(() => Array.from({ length: to.value - from.value + 1 }, (_, index) => from.value + index));
const prices = computed(() =>
  [...new Set(blocks.value.map((block) => block.pricePerHour))].filter((price) => price !== null).sort((a, b) => a - b),
);

function shade(price: number) {
  const rank = prices.value.indexOf(price) / Math.max(prices.value.length - 1, 1);
  return SHADES[Math.round(rank * (SHADES.length - 1))];
}
const place = (start: number, end: number) => ({
  top: `${(start / 60 - from.value) * HOUR_PX}px`,
  height: `${((end - start) / 60) * HOUR_PX - 1}px`,
});
</script>

<template>
  <div class="week">
    <div />
    <div v-for="day in WEEKDAYS" :key="day" class="day-name">{{ weekday(day, 'short') }}</div>
    <div class="times" :style="{ height: `${(to - from) * HOUR_PX}px` }">
      <span v-for="hour in ticks" :key="hour" :style="{ top: `${(hour - from) * HOUR_PX}px` }">
        {{ (hour - from) % 2 === 0 ? formatTime(hour * 60) : '' }}
      </span>
    </div>
    <div v-for="day in WEEKDAYS" :key="day" class="day" :style="{ backgroundSize: `100% ${HOUR_PX}px` }">
      <div
        v-for="block in blocks.filter((item) => item.weekday === day)"
        :key="block.start"
        class="block"
        :class="{ gap: block.pricePerHour === null }"
        :style="[place(block.start, block.end), block.pricePerHour !== null ? shade(block.pricePerHour) : {}]"
        :title="`${weekday(day, 'long')} ${formatTime(block.start)}–${formatTime(block.end)}`"
      >
        {{ block.pricePerHour === null ? '?' : block.pricePerHour / 100 }}
      </div>
    </div>
  </div>
  <p class="mt-4 text-sm text-muted">
    {{ $t('club.prices.price') }}
    <template v-if="blocks.some((block) => block.pricePerHour === null)">
      · <span class="block gap sample">?</span> {{ $t('club.prices.noPrice') }}
    </template>
  </p>
</template>

<style scoped>
.week {
  display: grid;
  grid-template-columns: 44px repeat(7, minmax(0, 1fr));
  gap: 0 3px;
  font-variant-numeric: tabular-nums;
}
.day-name {
  padding-bottom: 12px;
  font-size: 0.875rem;
  font-weight: 650;
  text-align: center;
}
.times {
  position: relative;
  color: var(--color-muted);
  font-size: 0.75rem;
}
.times span {
  position: absolute;
  transform: translateY(-50%);
}
.day {
  position: relative;
  background-color: #e6eee9;
  background-image: linear-gradient(#d3dfd8 1px, transparent 1px);
}
.block {
  position: absolute;
  inset-inline: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border-radius: 3px;
  font-size: 0.8125rem;
  font-weight: 700;
  line-height: 1;
}
.gap {
  background: repeating-linear-gradient(135deg, #fbe3e1 0 5px, #fff 5px 10px);
  box-shadow: inset 0 0 0 2px #b3261e;
  color: #b3261e;
}
.sample {
  position: static;
  display: inline-flex;
  width: 22px;
  height: 18px;
  vertical-align: -3px;
}
</style>
