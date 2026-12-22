<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';

/**
 * Court lines and a ball behind every page, so a wide screen is not an empty wall. The layers drift at different
 * speeds as the page scrolls and the pointer moves, which gives it some depth. It never takes a click, and for
 * people who ask for less motion it simply stays where it is.
 */
const root = ref<HTMLElement>();
let frame = 0;
const target = { x: 0, y: 0 };
const current = { x: 0, y: 0, scroll: 0 };

function paint() {
  frame = 0;
  const scroll = window.scrollY;
  current.x += (target.x - current.x) * 0.08;
  current.y += (target.y - current.y) * 0.08;
  current.scroll += (scroll - current.scroll) * 0.12;
  const style = root.value?.style;
  style?.setProperty('--mx', current.x.toFixed(3));
  style?.setProperty('--my', current.y.toFixed(3));
  style?.setProperty('--sy', current.scroll.toFixed(1));
  const settled = Math.abs(target.x - current.x) < 0.002 && Math.abs(target.y - current.y) < 0.002 && Math.abs(scroll - current.scroll) < 0.3;
  if (!settled) frame = requestAnimationFrame(paint);
}
const wake = () => {
  if (!frame) frame = requestAnimationFrame(paint);
};
function point(event: PointerEvent) {
  if (event.pointerType === 'touch') return;
  target.x = (event.clientX / window.innerWidth - 0.5) * 2;
  target.y = (event.clientY / window.innerHeight - 0.5) * 2;
  wake();
}

onMounted(() => {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  window.addEventListener('scroll', wake, { passive: true });
  window.addEventListener('pointermove', point, { passive: true });
  wake();
});
onBeforeUnmount(() => {
  window.removeEventListener('scroll', wake);
  window.removeEventListener('pointermove', point);
  cancelAnimationFrame(frame);
});
</script>

<template>
  <div ref="root" class="backdrop" aria-hidden="true">
    <svg viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" focusable="false">
      <g class="layer far">
        <g transform="translate(1180 330) rotate(-14)" class="lines">
          <rect x="-480" y="-240" width="960" height="480" rx="6" />
          <path d="M-480 -176H480M-480 176H480M-240 -176V176M240 -176V176M-240 0H240M0 -240V240" />
        </g>
      </g>
      <g class="layer mid">
        <g transform="translate(230 820) rotate(9)" class="lines soft">
          <rect x="-300" y="-150" width="600" height="300" rx="5" />
          <path d="M-300 -110H300M-300 110H300M-150 -110V110M150 -110V110M-150 0H150M0 -150V150" />
        </g>
        <circle cx="1420" cy="880" r="46" class="ring" />
        <circle cx="70" cy="170" r="22" class="ring" />
      </g>
      <g class="layer near">
        <path d="M-20 930C60 760 140 640 205 560" class="trail" />
        <g class="ball">
          <circle cx="215" cy="545" r="30" />
          <path d="M191 527C207 537 207 553 191 563M239 527C223 537 223 553 239 563" />
        </g>
      </g>
    </svg>
  </div>
</template>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 0;
  overflow: hidden;
  pointer-events: none;
}
svg {
  display: block;
  width: 100%;
  height: 100%;
}
.lines,
.ring,
.trail,
.ball path {
  fill: none;
  stroke: var(--c-brand);
  stroke-width: 3;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.lines {
  opacity: 0.1;
}
.lines.soft {
  opacity: 0.07;
}
.ring {
  opacity: 0.1;
}
.trail {
  opacity: 0.18;
  stroke-dasharray: 2 16;
}
.ball circle {
  fill: var(--c-ball);
  opacity: 0.75;
}
.ball path {
  opacity: 0.25;
}
.layer {
  will-change: transform;
}
.far {
  transform: translate3d(calc(var(--mx, 0) * -10px), calc(var(--my, 0) * -8px - var(--sy, 0) * 0.04px), 0);
}
.mid {
  transform: translate3d(calc(var(--mx, 0) * -22px), calc(var(--my, 0) * -16px - var(--sy, 0) * 0.09px), 0);
}
.near {
  transform: translate3d(calc(var(--mx, 0) * -40px), calc(var(--my, 0) * -28px - var(--sy, 0) * 0.16px), 0);
}
.ball {
  transform-box: fill-box;
  transform-origin: center;
  transform: rotate(calc(var(--sy, 0) * 0.08deg));
}
</style>
