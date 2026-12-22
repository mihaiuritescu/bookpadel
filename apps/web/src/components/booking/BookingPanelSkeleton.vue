<script setup lang="ts">
import Skel from '@/components/Skel.vue';

// Same rows and sizes as BookingPanel.
</script>

<template>
  <div class="panel">
    <div class="flex min-w-0 flex-col gap-6">
      <div>
        <p class="mb-2"><Skel width="3em" /></p>
        <div class="flex gap-1.5 overflow-hidden pt-[3px] pb-[10px]">
          <Skel v-for="day in 12" :key="day" width="56px" height="75px" class="shrink-0" />
        </div>
      </div>
      <div class="flex flex-col gap-x-10 gap-y-6 sm:flex-row">
        <div>
          <p class="mb-2"><Skel width="4em" /></p>
          <div class="flex gap-2"><Skel v-for="duration in 3" :key="duration" width="64px" height="48px" /></div>
        </div>
        <div>
          <p class="mb-2"><Skel width="6em" /></p>
          <div class="flex"><Skel width="160px" height="48px" /></div>
        </div>
      </div>
      <div>
        <p class="mb-2"><Skel width="7em" /></p>
        <div class="times"><Skel v-for="time in 32" :key="time" height="64px" /></div>
      </div>
    </div>
    <div class="side"><Skel width="80%" /></div>
  </div>
</template>

<style scoped>
.panel {
  display: grid;
  gap: 28px 40px;
}
@media (min-width: 900px) {
  .panel {
    grid-template-columns: 1fr 340px;
  }
}
.times {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(76px, 1fr));
  gap: 8px;
}
.side {
  align-self: start;
  padding: 20px;
  border-radius: var(--radius-sm);
  background: var(--c-surface);
}
</style>
