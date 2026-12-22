<script setup lang="ts">
import type { AdminReport } from '@bookpadel/shared';
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { reportApi } from '@/api/social.ts';
import ListSkeleton from '@/components/ListSkeleton.vue';
import LoadState from '@/components/LoadState.vue';
import { useAction } from '@/composables/useAction.ts';
import { useFormat } from '@/composables/useFormat.ts';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';
import { usePersonName } from '@/composables/usePersonName.ts';

const { t } = useI18n();
const { date, clock } = useFormat();
const show = ref<'open' | 'closed'>('open');
const { data: reports, failed, load } = useKeyedLoad(
  () => show.value,
  (key) => reportApi.list(key === 'closed'),
);
const { pending, run } = useAction();

const suspending = ref<AdminReport['reported']>();
const dialogOpen = ref(false);
function ask(person: AdminReport['reported']) {
  suspending.value = person;
  dialogOpen.value = true;
}
async function setSuspended(id: string, suspended: boolean) {
  await run(() => reportApi.setSuspended(id, suspended), t(suspended ? 'reports.suspended' : 'reports.unsuspended'));
  dialogOpen.value = false;
  await load();
}
async function close(id: string) {
  await run(() => reportApi.close(id), t('reports.closedToast'));
  await load();
}
const reporterText = (report: AdminReport) =>
  t('reports.by', {
    name: report.reporter.email ? `${report.reporter.name} (${report.reporter.email})` : nameOr(report.reporter.name),
    date: date(report.createdAt),
  });
const { nameOr } = usePersonName();
</script>

<template>
  <div class="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
    <div class="mb-6 flex flex-wrap items-center justify-between gap-4">
      <h1>{{ $t('titles.adminReports') }}</h1>
      <select v-model="show" class="select" :aria-label="$t('titles.adminReports')">
        <option value="open">{{ $t('reports.open') }}</option>
        <option value="closed">{{ $t('reports.closed') }}</option>
      </select>
    </div>
    <LoadState v-if="!reports" :failed="failed" @retry="load"><ListSkeleton :rows="4" /></LoadState>
    <p v-else-if="reports.length === 0" class="text-muted">{{ $t('reports.empty') }}</p>
    <template v-else>
      <article v-for="report in reports" :key="report.id">
        <h2>{{ $t(`player.reasons.${report.reason}`) }}</h2>
        <p class="mt-1 wrap-anywhere">
          <strong>{{ nameOr(report.reported.name) }}</strong><template v-if="report.reported.email">, {{ report.reported.email }}</template>
          <span v-if="report.reported.isSuspended" class="font-semibold text-[rgb(var(--v-theme-error))]"> · {{ $t('reports.isSuspended') }}</span>
        </p>
        <p class="wrap-anywhere text-muted">{{ reporterText(report) }}</p>
        <p v-if="report.details" class="mt-3 wrap-anywhere whitespace-pre-line">{{ report.details }}</p>
        <details v-if="report.messages.length > 0" class="mt-3">
          <summary>{{ $t('reports.messages') }} ({{ report.messages.length }})</summary>
          <p v-for="(message, index) in report.messages" :key="index" class="mt-2 wrap-anywhere whitespace-pre-line"><span class="text-sm text-muted">{{ date(message.createdAt) }}, {{ clock(message.createdAt) }}</span><br /><strong>{{ nameOr(message.isFromReported ? report.reported.name : report.reporter.name) }}:</strong> {{ message.body }}</p>
        </details>
        <p v-else class="mt-3 text-muted">{{ $t('reports.noMessages') }}</p>
        <div class="mt-4 flex flex-wrap gap-2">
          <v-btn v-if="!report.isClosed" color="primary" :disabled="pending" @click="close(report.id)">{{ $t('reports.close') }}</v-btn>
          <template v-if="!report.reported.isDeleted">
            <v-btn v-if="report.reported.isSuspended" variant="outlined" color="primary" :disabled="pending" @click="setSuspended(report.reported.id, false)">{{ $t('reports.unsuspend') }}</v-btn>
            <v-btn v-else variant="outlined" color="error" :disabled="pending" @click="ask(report.reported)">{{ $t('reports.suspend') }}</v-btn>
          </template>
        </div>
      </article>
    </template>
    <v-dialog v-model="dialogOpen" max-width="440">
      <v-card v-if="suspending" :title="$t('reports.suspendTitle')" :text="$t('reports.suspendText', { name: suspending.name })">
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="dialogOpen = false">{{ $t('common.cancel') }}</v-btn>
          <v-btn variant="flat" color="error" :loading="pending" @click="setSuspended(suspending.id, true)">{{ $t('reports.suspend') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<style scoped>
article {
  margin-bottom: 12px;
  padding: 22px 24px;
  border-radius: var(--radius-xl);
  background: var(--c-surface);
}
summary {
  font-weight: 600;
  cursor: pointer;
}
</style>
