<script setup lang="ts">
// A map in the colours of the app. Only the map library and its tiles are loaded from outside; the look is our own
// style, built from the theme tokens, so it follows light and dark.
import type { Map as MapLibreMap, Marker, StyleSpecification } from 'maplibre-gl';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = defineProps<{
  location: { lat: number; lng: number } | null;
  /** Click or drag to move the pin. */
  editable?: boolean;
  label: string;
}>();
const emit = defineEmits<{ pick: [location: { lat: number; lng: number }] }>();

const TILES = 'https://tiles.openfreemap.org/planet';
const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
// The middle of Romania, until there is a pin.
const ROMANIA = { lng: 24.97, lat: 45.94 };

const element = ref<HTMLDivElement>();
const isLoading = ref(true);
const failed = ref(false);
let map: MapLibreMap | undefined;
let marker: Marker | undefined;
let lib: typeof import('maplibre-gl') | undefined;
let themeWatcher: MutationObserver | undefined;

const colour = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(`--c-${name}`).trim();

function buildStyle(): StyleSpecification {
  const land = colour('surface-variant');
  const road = colour('surface');
  const roadEdge = colour('line');
  const text = colour('text-muted');
  const roads = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service'];
  const width = (base: number) => ['interpolate', ['exponential', 1.5], ['zoom'], 8, base * 0.2, 14, base, 18, base * 4] as const;
  const road_filter = ['in', ['get', 'class'], ['literal', roads]] as const;
  return {
    version: 8,
    sources: { openmaptiles: { type: 'vector', url: TILES } },
    glyphs: GLYPHS,
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': land } },
      {
        id: 'green',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landcover',
        filter: ['in', ['get', 'class'], ['literal', ['wood', 'grass']]],
        paint: { 'fill-color': colour('price-1'), 'fill-opacity': 0.7 },
      },
      { id: 'park', type: 'fill', source: 'openmaptiles', 'source-layer': 'park', paint: { 'fill-color': colour('price-1') } },
      { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water', paint: { 'fill-color': colour('price-2') } },
      {
        id: 'river',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'waterway',
        paint: { 'line-color': colour('price-2'), 'line-width': width(1.5) },
      },
      {
        id: 'buildings',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'building',
        minzoom: 14,
        paint: { 'fill-color': colour('surface-strong'), 'fill-opacity': 0.55 },
      },
      {
        id: 'road-edge',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: road_filter,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': roadEdge, 'line-width': width(2.4) },
      },
      {
        id: 'road',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: road_filter,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': road, 'line-width': width(1.8) },
      },
      {
        id: 'border',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'boundary',
        filter: ['==', ['get', 'admin_level'], 2],
        paint: { 'line-color': colour('line-strong'), 'line-width': 1, 'line-dasharray': [3, 2] },
      },
      {
        id: 'places',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'place',
        filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'village', 'suburb']]],
        layout: {
          'text-field': ['coalesce', ['get', 'name:latin'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-size': ['match', ['get', 'class'], 'city', 15, 'town', 13, 12],
        },
        paint: { 'text-color': text, 'text-halo-color': land, 'text-halo-width': 1.5 },
      },
      {
        id: 'streets',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'transportation_name',
        minzoom: 15,
        layout: {
          'symbol-placement': 'line',
          'text-field': ['coalesce', ['get', 'name:latin'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-size': 11,
        },
        paint: { 'text-color': text, 'text-halo-color': road, 'text-halo-width': 1.5 },
      },
    ],
  } as StyleSpecification;
}

function pin() {
  const pinElement = document.createElement('div');
  pinElement.className = props.editable ? 'map-pin draggable' : 'map-pin';
  return pinElement;
}

function showPin() {
  if (!map || !lib) return;
  if (!props.location) {
    marker?.remove();
    marker = undefined;
    return;
  }
  const lngLat: [number, number] = [props.location.lng, props.location.lat];
  if (!marker) {
    marker = new lib.Marker({ element: pin(), draggable: props.editable }).setLngLat(lngLat).addTo(map);
    marker.on('dragend', () => {
      const { lat, lng } = marker!.getLngLat();
      emit('pick', { lat, lng });
    });
  } else {
    marker.setLngLat(lngLat);
  }
  marker.setDraggable(Boolean(props.editable));
}

onMounted(async () => {
  try {
    lib = await import('maplibre-gl');
    // Once bundled, the library no longer finds its worker next to itself, so the build serves it as a file of ours.
    lib.setWorkerUrl((await import('maplibre-gl/dist/maplibre-gl-worker.mjs?url')).default);
    await import('maplibre-gl/dist/maplibre-gl.css');
  } catch {
    failed.value = true;
    return;
  }
  if (!element.value) return;
  const start = props.location ?? ROMANIA;
  map = new lib.Map({
    container: element.value,
    style: buildStyle(),
    center: [start.lng, start.lat],
    zoom: props.location ? 15 : 5.5,
    minZoom: 4,
    maxZoom: 19,
    attributionControl: { compact: true },
    // On a phone a swipe over the map should scroll the page.
    cooperativeGestures: !props.editable,
  });
  map.addControl(new lib.NavigationControl({ showCompass: false }), 'top-right');
  map.on('load', () => (isLoading.value = false));
  map.on('error', () => {
    if (isLoading.value) failed.value = true;
  });
  map.on('click', (event) => {
    if (props.editable) emit('pick', { lat: event.lngLat.lat, lng: event.lngLat.lng });
  });
  showPin();
  // The theme changes the tokens, and so the colours of the map.
  themeWatcher = new MutationObserver(() => map?.setStyle(buildStyle()));
  themeWatcher.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
});

watch(
  () => [props.location?.lat, props.location?.lng, props.editable],
  () => {
    showPin();
    if (map && props.location && !props.editable) map.easeTo({ center: [props.location.lng, props.location.lat], zoom: 15 });
  },
);

onBeforeUnmount(() => {
  themeWatcher?.disconnect();
  map?.remove();
});
</script>

<template>
  <div class="club-map" :class="{ editable }">
    <div ref="element" class="canvas" role="region" :aria-label="label" />
    <div v-if="isLoading || failed" class="state">{{ failed ? $t('map.failed') : $t('map.loading') }}</div>
  </div>
</template>

<style scoped>
.club-map {
  position: relative;
  height: clamp(240px, 42vw, 380px);
  overflow: hidden;
  border-radius: var(--radius-lg);
  background: var(--c-surface-variant);
}
.canvas {
  position: absolute;
  inset: 0;
}
.editable .canvas :deep(.maplibregl-canvas) {
  cursor: crosshair;
}
.state {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 16px;
  color: var(--c-text-muted);
  text-align: center;
  pointer-events: none;
}
.canvas :deep(.maplibregl-ctrl-group) {
  overflow: hidden;
  border-radius: var(--radius-sm);
  background: var(--c-surface);
  box-shadow: var(--shadow-2);
}
.canvas :deep(.maplibregl-ctrl-group button + button) {
  border-top-color: var(--c-line);
}
:root[data-theme='dark'] .canvas :deep(.maplibregl-ctrl-icon) {
  filter: invert(1);
}
.canvas :deep(.maplibregl-ctrl-attrib) {
  background: var(--c-glass-bg);
  color: var(--c-text-muted);
}
.canvas :deep(.maplibregl-ctrl-attrib a) {
  color: inherit;
}
</style>

<style>
/* The pin is made by the library outside this component, so its style cannot be scoped. */
.map-pin {
  width: 30px;
  height: 30px;
  border: 4px solid var(--c-surface);
  border-radius: 50%;
  background: var(--c-brand);
  box-shadow: var(--shadow-2);
}
.map-pin::after {
  content: '';
  position: absolute;
  inset: 5px;
  border-radius: 50%;
  background: var(--c-ball);
}
:root[data-theme='dark'] .map-pin::after {
  background: var(--c-on-brand);
}
.map-pin.draggable {
  cursor: grab;
}
</style>
