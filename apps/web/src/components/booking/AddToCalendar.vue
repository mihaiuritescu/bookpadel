<script setup lang="ts">
import { googleCalendarUrl, icsFile, type CalendarEvent, type Match } from '@bookpadel/shared';
import { mdiCalendarPlus } from '@mdi/js';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

const props = defineProps<{ match: Match }>();
const { t } = useI18n();
const router = useRouter();

const event = computed((): CalendarEvent => {
  const { club, court } = props.match;
  const link = router.resolve({ name: 'booking', params: { id: props.match.id } }).href;
  return {
    id: props.match.id,
    title: t('addToCalendar.title', { club: club.name }),
    startsAt: props.match.startsAt,
    duration: props.match.duration,
    location: `${club.name}, ${club.address}, ${club.city}`,
    description: [
      `${t('bookings.court')}: ${court.name} (${t(`court.type.${court.type}`)}, ${t(`court.environment.${court.environment}`)})`,
      `${t('addToCalendar.phone')}: ${club.phone}`,
    ].join('\n'),
    url: new URL(link, window.location.origin).href,
  };
});

/** Most calendar apps open the file; phones offer to add the event at once. */
function download() {
  const file = new Blob([icsFile(event.value)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(file);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `bookpadel-${props.match.date}.ics`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
</script>

<template>
  <v-menu>
    <template #activator="{ props: menu }">
      <v-btn v-bind="menu" :prepend-icon="mdiCalendarPlus" variant="outlined" color="primary">{{ $t('addToCalendar.button') }}</v-btn>
    </template>
    <v-list>
      <v-list-item :href="googleCalendarUrl(event)" target="_blank" rel="noopener noreferrer" :title="$t('addToCalendar.google')" />
      <v-list-item :title="$t('addToCalendar.file')" :subtitle="$t('addToCalendar.fileHint')" @click="download" />
    </v-list>
  </v-menu>
</template>
