<script setup lang="ts">
// A gallery of the interface kit, for development only: the route exists only in the dev server.
import { ref } from 'vue';
import AvatarStack from '@/components/ui/AvatarStack.vue';
import BentoTile from '@/components/ui/BentoTile.vue';
import BottomSheet from '@/components/ui/BottomSheet.vue';
import CourtArt from '@/components/ui/CourtArt.vue';
import GlassSurface from '@/components/ui/GlassSurface.vue';
import SegmentedControl from '@/components/ui/SegmentedControl.vue';
import SlotChip from '@/components/ui/SlotChip.vue';
import StatusPill from '@/components/ui/StatusPill.vue';
import TimeHero from '@/components/ui/TimeHero.vue';

const people = ['Ana Pop', 'Vlad Ionescu', 'Ioana Rus', 'Ștefan Mara', 'Dan Ene'].map((n) => {
  const [firstName, lastName] = n.split(' ') as [string, string];
  return { firstName, lastName, avatarUrl: null };
});
const view = ref<'day' | 'week'>('day');
const slot = ref('19:30');
const sheet = ref(false);
</script>

<template>
  <div class="mx-auto grid w-full max-w-6xl gap-4 px-4 py-8 sm:grid-cols-2 sm:px-6">
    <BentoTile tone="brand" class="sm:col-span-2">
      <TimeHero time="19:30" caption="joi, 12 martie · Teren 2" />
      <CourtArt class="mt-4 max-w-sm" />
    </BentoTile>
    <BentoTile>
      <h2>Slots</h2>
      <div class="mt-3 flex flex-wrap gap-2">
        <SlotChip v-for="t in ['18:00', '19:30', '21:00']" :key="t" :time="t" price="80 lei" :selected="slot === t" @click="slot = t" />
        <SlotChip time="20:00" price="80 lei" taken />
      </div>
    </BentoTile>
    <BentoTile tone="raised">
      <h2>Controls</h2>
      <div class="mt-3 flex flex-wrap items-center gap-3">
        <SegmentedControl v-model="view" label="View" :options="[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }]" />
        <StatusPill>Open</StatusPill>
        <StatusPill tone="brand">Confirmed</StatusPill>
        <StatusPill tone="ball">Pending</StatusPill>
        <StatusPill tone="danger">Cancelled</StatusPill>
      </div>
    </BentoTile>
    <BentoTile>
      <h2>Players</h2>
      <AvatarStack class="mt-3" :users="people.slice(0, 3)" :free="1" :size="44" />
    </BentoTile>
    <BentoTile tone="ball">
      <h2>Glass and sheet</h2>
      <GlassSurface class="mt-3 rounded-3xl p-4">Frosted glass</GlassSurface>
      <v-btn class="mt-3" variant="outlined" @click="sheet = true">Open sheet</v-btn>
    </BentoTile>
    <BottomSheet v-model="sheet" title="Book a court">
      <TimeHero time="19:30" caption="joi, 12 martie" />
      <template #actions><v-btn color="primary" @click="sheet = false">Confirm</v-btn></template>
    </BottomSheet>
  </div>
</template>
