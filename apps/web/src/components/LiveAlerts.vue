<script setup lang="ts">
import { mdiClose } from '@mdi/js';
import type { AppNotification } from '@bookpadel/shared';
import { useI18n } from 'vue-i18n';
import { useLive } from '@/composables/useLive.ts';
import { useNotificationInfo } from '@/composables/useNotificationInfo.ts';
import { FADES_AFTER_MS, useAlertsStore } from '@/stores/alerts.ts';

/** A notification that arrives while the app is open: visible, with the next step in one tap. */
const alerts = useAlertsStore();
const { t } = useI18n();
const { text, detail, target } = useNotificationInfo();
useLive('notification', (notification: AppNotification) => alerts.push(notification));

const timeout = (item: AppNotification) => (alerts.staysUntilClosed(item) ? -1 : FADES_AFTER_MS);
const action = (item: AppNotification) => t(item.type === 'waitlist_free' ? 'alerts.book' : 'alerts.view');
</script>

<template>
  <!-- A new key for each one, so that its own time starts when it appears. -->
  <v-snackbar
    :key="alerts.current?.id"
    :model-value="!!alerts.current"
    location="top"
    color="surface"
    class="alert"
    :timeout="alerts.current ? timeout(alerts.current) : 0"
    multi-line
    @update:model-value="(open: boolean) => !open && alerts.dismiss()"
  >
    <div v-if="alerts.current" :role="alerts.staysUntilClosed(alerts.current) ? 'alert' : 'status'" class="body">
      <strong class="block">{{ text(alerts.current) }}</strong>
      <span v-if="detail(alerts.current)" class="block text-sm">{{ detail(alerts.current) }}</span>
    </div>
    <template #actions>
      <template v-if="alerts.current">
        <v-btn color="secondary" variant="flat" :to="target(alerts.current)" @click="alerts.dismiss()">{{ action(alerts.current) }}</v-btn>
        <v-btn :icon="mdiClose" variant="text" size="small" :aria-label="$t('common.close')" @click="alerts.dismiss()" />
      </template>
    </template>
  </v-snackbar>
</template>

<style scoped>
/* Under the header, so that the menu and the bell stay in reach. */
.alert {
  padding-top: 64px;
}
.body {
  min-width: 0;
  color: var(--color-ink);
  overflow-wrap: anywhere;
}
</style>
