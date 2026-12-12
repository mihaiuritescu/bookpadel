<script setup lang="ts">
import type { ClubDetails } from '@bookpadel/shared';
import { ref } from 'vue';
import BookingRulesForm from '@/components/club/BookingRulesForm.vue';
import ClosuresEditor from '@/components/club/ClosuresEditor.vue';
import HoursEditor from '@/components/club/HoursEditor.vue';
import PageSection from '@/components/PageSection.vue';
import { useUnsavedGuard } from '@/composables/useUnsavedGuard.ts';

defineProps<{ club: ClubDetails }>();
const hoursDirty = ref(false);
useUnsavedGuard(hoursDirty);
</script>

<template>
  <div>
    <PageSection :title="$t('club.schedule.hours')" :hint="$t('club.schedule.hoursHint')">
      <HoursEditor v-model:dirty="hoursDirty" :hours="club.hours" />
    </PageSection>
    <PageSection :title="$t('club.schedule.rules')">
      <BookingRulesForm :club="club" />
    </PageSection>
    <PageSection :title="$t('club.schedule.closures')" :hint="$t('club.schedule.closuresHint')">
      <ClosuresEditor :closures="club.closures" />
    </PageSection>
  </div>
</template>
