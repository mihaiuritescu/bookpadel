<script setup lang="ts">
import { mdiClose } from '@mdi/js';
import type { AppNotification } from '@bookpadel/shared';
import { onBeforeUnmount, onMounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { useNotificationInfo } from '@/composables/useNotificationInfo.ts';
import { FADES_AFTER_MS, useAlertsStore } from '@/stores/alerts.ts';

/** One alert. Its time starts when it appears on screen, not when it came, so that one that waited is read too. */
const props = defineProps<{ item: AppNotification }>();
const alerts = useAlertsStore();
const { t } = useI18n();
const { text, detail, target } = useNotificationInfo();
const stays = alerts.staysUntilClosed(props.item);
const action = t(props.item.type === 'waitlist_free' ? 'alerts.book' : 'alerts.view');
let timer: ReturnType<typeof setTimeout> | undefined;
onMounted(() => {
  if (!stays) timer = setTimeout(() => alerts.dismiss(props.item.id), FADES_AFTER_MS);
});
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <div class="card">
    <div :role="stays ? 'alert' : 'status'" class="body">
      <strong class="block">{{ text(item) }}</strong>
      <span v-if="detail(item)" class="block text-sm">{{ detail(item) }}</span>
    </div>
    <div class="actions">
      <v-btn color="secondary" variant="flat" :to="target(item)" @click="alerts.dismiss(item.id)">{{ action }}</v-btn>
      <v-btn :icon="mdiClose" variant="text" size="small" :aria-label="$t('common.close')" @click="alerts.dismiss(item.id)" />
    </div>
  </div>
</template>

<style scoped>
.card {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  max-width: 560px;
  padding: 12px 12px 12px 18px;
  background: rgb(var(--v-theme-surface));
  border-radius: 8px;
  box-shadow: 0 3px 10px rgb(0 0 0 / 0.25), 0 1px 3px rgb(0 0 0 / 0.2);
  pointer-events: auto;
}
.body {
  flex: 1;
  min-width: 0;
  color: var(--color-ink);
  overflow-wrap: anywhere;
}
.actions {
  display: flex;
  align-items: center;
  flex-shrink: 0;
}
</style>
