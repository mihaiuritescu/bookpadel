<script setup lang="ts">
import { mdiClose } from '@mdi/js';
import { weekdayOf, type WaitlistEntry } from '@bookpadel/shared';
import { onMounted } from 'vue';
import LoadState from '@/components/LoadState.vue';
import Skel from '@/components/Skel.vue';
import { useAction } from '@/composables/useAction.ts';
import { useFormat } from '@/composables/useFormat.ts';
import { useLive } from '@/composables/useLive.ts';
import { useWaitlistStore } from '@/stores/waitlist.ts';
import { useI18n } from 'vue-i18n';

const waitlist = useWaitlistStore();
const { t } = useI18n();
const { locale } = useI18n();
const { weekday, day, playing } = useFormat();
const month = (date: string) =>
  new Intl.DateTimeFormat(locale.value, { month: 'short', timeZone: 'UTC' }).format(new Date(date)).replace('.', '');
const { pending, run } = useAction();

onMounted(() => void waitlist.load());
// A court being given back changes the list: "a court was free" shows up at once.
useLive('notification', () => void waitlist.load());
useLive('resync', () => void waitlist.load());

const target = (entry: WaitlistEntry) => ({
  name: 'club-page',
  params: { id: entry.clubId },
  query: { date: entry.date, start: String(entry.start), duration: String(entry.duration) },
});
const leave = (entry: WaitlistEntry) => run(() => waitlist.leave(entry.id), t('waitlist.left'));
</script>

<template>
  <LoadState v-if="!waitlist.entries" :failed="waitlist.failed" @retry="waitlist.load">
    <div class="flex flex-col gap-3">
      <div v-for="row in 2" :key="row" class="row">
        <span class="date placeholder">
          <span>&nbsp;</span>
          <strong>&nbsp;</strong>
          <span>&nbsp;</span>
        </span>
        <span class="min-w-0 grow">
          <strong class="block text-lg"><Skel width="7em" /></strong>
          <span class="block"><Skel width="min(14em, 90%)" /></span>
          <span class="block"><Skel width="8em" /></span>
        </span>
      </div>
    </div>
  </LoadState>
  <ul v-else-if="waitlist.entries.length > 0" class="m-0 flex list-none flex-col gap-3 p-0">
    <li v-for="entry in waitlist.entries" :key="entry.id" class="row">
      <RouterLink :to="target(entry)" class="link flex min-w-0 grow items-center gap-4">
        <span class="date" :title="day(entry.date)">
          <span>{{ weekday(weekdayOf(entry.date), 'short') }}</span>
          <strong>{{ Number(entry.date.slice(8)) }}</strong>
          <span>{{ month(entry.date) }}</span>
        </span>
        <span class="min-w-0 grow">
          <strong class="block text-lg">{{ playing(entry.start, entry.duration) }}</strong>
          <span class="block wrap-anywhere">{{ entry.clubName }}</span>
          <span v-if="entry.notified" class="font-semibold text-accent">{{ $t('waitlist.notified') }}</span>
          <span v-else class="text-muted">{{ $t('waitlist.waitingNow') }}</span>
        </span>
      </RouterLink>
      <v-btn :icon="mdiClose" variant="text" size="small" :loading="pending" :aria-label="$t('waitlist.leave')" @click="leave(entry)" />
    </li>
  </ul>
  <p v-else class="text-muted">{{ $t('bookings.emptyWaiting') }}</p>
</template>

<style scoped>
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 12px 12px 16px;
  border-radius: var(--radius-sm);
  background: var(--c-surface);
}
.link {
  color: inherit;
  text-decoration: none;
}
.date {
  display: flex;
  flex: 0 0 60px;
  flex-direction: column;
  align-items: center;
  padding: 7px 0;
  border-radius: var(--radius-xs);
  background: var(--c-brand);
  color: var(--c-on-brand);
  font-size: 0.8125rem;
  line-height: 1.25;
}
.date strong {
  font-size: 1.375rem;
}
.placeholder {
  background: var(--c-surface-strong);
}
</style>
