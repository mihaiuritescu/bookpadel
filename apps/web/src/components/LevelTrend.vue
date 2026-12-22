<script setup lang="ts">
import type { LevelPoint } from '@bookpadel/shared';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useFormat } from '@/composables/useFormat.ts';

const props = defineProps<{ points: LevelPoint[]; label?: string }>();
const { t } = useI18n();
const { date } = useFormat();

// As wide as the card, so that dots stay round whatever the screen.
const width = ref(320);
const HEIGHT = 96;
const PAD = 10;

const figure = ref<HTMLElement>();
let observer: ResizeObserver | undefined;
onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    if (entry) width.value = Math.max(Math.round(entry.contentRect.width), 160);
  });
  if (figure.value) observer.observe(figure.value);
});
onBeforeUnmount(() => observer?.disconnect());

const active = ref<number | null>(null);
const tip = computed(() => {
  const point = active.value === null ? undefined : coordinates.value[active.value];
  if (!point) return null;
  const delta = Math.round((point.level - point.before) * 100) / 100;
  // Kept inside the card: near an edge the tip leans on that side instead of being cut off.
  const share = point.x / width.value;
  return { point, delta, left: `${share * 100}%`, shift: share < 0.2 ? '0%' : share > 0.8 ? '-100%' : '-50%' };
});

const first = computed(() => props.points[0]!);
const last = computed(() => props.points[props.points.length - 1]!);

// The line always fills the height, so that a small change is still visible; the numbers say how small.
const coordinates = computed(() => {
  const levels = props.points.map((point) => point.level);
  const low = Math.min(...levels);
  const high = Math.max(...levels);
  const span = Math.max(high - low, 0.1);
  const middle = (high + low) / 2;
  return props.points.map((point, index) => ({
    x: PAD + (index / Math.max(props.points.length - 1, 1)) * (width.value - 2 * PAD),
    y: PAD + (1 - (point.level - (middle - span / 2)) / span) * (HEIGHT - 2 * PAD),
    ...point,
  }));
});
const line = computed(() => coordinates.value.map(({ x, y }, index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' '));
const area = computed(() => `${line.value} L${coordinates.value.at(-1)!.x.toFixed(1)} ${HEIGHT} L${PAD} ${HEIGHT} Z`);
const sign = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(2)}`;
const summary = computed(() =>
  t('stats.trendSummary', { from: first.value.before.toFixed(2), to: last.value.level.toFixed(2), n: props.points.length }),
);
</script>

<template>
  <figure ref="figure" class="trend" data-testid="level-history">
    <figcaption>
      <span class="label">{{ label ?? $t('stats.trend') }} <span class="over">· {{ $t('stats.trendOver', { n: points.length }) }}</span></span>
      <span class="now">{{ last.level.toFixed(2) }}</span>
    </figcaption>
    <div class="plot">
    <svg :viewBox="`0 0 ${width} ${HEIGHT}`" role="img" :aria-label="summary">
      <path :d="area" class="area" />
      <path :d="line" class="line" />
      <circle :cx="coordinates.at(-1)!.x" :cy="coordinates.at(-1)!.y" r="6.5" class="last" />
      <circle v-for="point in coordinates" :key="point.date + point.x" :cx="point.x" :cy="point.y" r="3.5" class="dot" :class="{ on: tip?.point === point }" />
      <!-- Bigger, invisible targets: a dot is too small for a finger, and they can be reached by keyboard. -->
      <circle
        v-for="(point, index) in coordinates"
        :key="`hit-${point.date}${point.x}`"
        :cx="point.x"
        :cy="point.y"
        r="14"
        class="hit"
        tabindex="0"
        role="img"
        :aria-label="`${date(point.date)}: ${point.before.toFixed(2)} → ${point.level.toFixed(2)}`"
        @pointerenter="active = index"
        @pointerleave="active = null"
        @focus="active = index"
        @blur="active = null"
        @click="active = active === index ? null : index"
      />
    </svg>
    <div v-if="tip" class="tip" :style="{ left: tip.left, top: `${tip.point.y - 12}px`, transform: `translate(${tip.shift}, -100%)` }" role="status">
      <span class="when">{{ date(tip.point.date) }}</span>
      <span class="levels">{{ tip.point.before.toFixed(2) }} → <strong>{{ tip.point.level.toFixed(2) }}</strong></span>
      <span class="change" :class="{ up: tip.delta > 0, down: tip.delta < 0 }">{{ sign(tip.delta) }}</span>
    </div>
    </div>
    <div class="range"><span>{{ date(first.date) }}</span><span>{{ date(last.date) }}</span></div>
  </figure>
</template>

<style scoped>
.trend {
  margin: 16px 0 0;
  padding: 16px 18px 12px;
  border-radius: var(--radius-md);
  background: var(--c-surface-variant);
}
figcaption {
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.label {
  flex: 1;
  color: var(--c-text-muted);
  font-size: 0.875rem;
}
.over {
  white-space: nowrap;
}
.now {
  font-size: 1.75rem;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.plot {
  position: relative;
  margin-top: 8px;
}
svg {
  display: block;
  width: 100%;
  height: 96px;
  overflow: visible;
}
.area {
  fill: var(--c-price-1);
  opacity: 0.8;
}
.line {
  fill: none;
  stroke: var(--c-brand);
  stroke-width: 2.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.hit {
  fill: transparent;
  cursor: pointer;
  outline: none;
}
.hit:focus-visible {
  stroke: var(--c-focus);
  stroke-width: 2;
}
.dot.on {
  fill: var(--c-brand);
}
.dot {
  fill: var(--c-surface-variant);
  stroke: var(--c-brand);
  stroke-width: 2;
}
.last {
  fill: var(--c-ball);
  stroke: var(--c-brand);
  stroke-width: 3;
}
.range {
  display: flex;
  justify-content: space-between;
  margin-top: 6px;
  color: var(--c-text-muted);
  font-size: 0.75rem;
}
.tip {
  position: absolute;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 8px 12px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--c-line);
  background: var(--c-surface);
  color: var(--c-text);
  font-size: 0.8125rem;
  white-space: nowrap;
  pointer-events: none;
  box-shadow: var(--shadow-2);
}
.tip .when {
  color: var(--c-text-muted);
}
.tip .levels {
  font-variant-numeric: tabular-nums;
}
.tip .change {
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.tip .change.up {
  color: var(--c-success);
}
.tip .change.down {
  color: var(--c-danger);
}
</style>
