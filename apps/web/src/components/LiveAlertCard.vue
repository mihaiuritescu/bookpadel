<script setup lang="ts">
import { mdiClose } from '@mdi/js';
import { computed, onBeforeUnmount, onMounted, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useNotificationInfo } from '@/composables/useNotificationInfo.ts';
import { usePersonName } from '@/composables/usePersonName.ts';
import { type AlertItem, FADES_AFTER_MS, useAlertsStore } from '@/stores/alerts.ts';

/** One alert. Its time starts when it appears on screen, not when it came, so that one that waited is read too. */
const props = defineProps<{ item: AlertItem }>();
const alerts = useAlertsStore();
const { t } = useI18n();
const { text, detail, target } = useNotificationInfo();
const { fullNameOf } = usePersonName();
const stays = alerts.staysUntilClosed(props.item);
const shown = computed(() => {
  const item = props.item;
  if (item.kind === 'message') {
    const sender = item.message.sender;
    return {
      title: sender ? fullNameOf(sender) : t('nav.messages'),
      subtitle: item.message.body,
      link: { name: 'conversation', params: { id: item.message.conversationId } },
      action: t('alerts.reply'),
    };
  }
  const note = item.notification;
  return {
    title: text(note),
    subtitle: detail(note),
    link: target(note),
    action: t(note.type === 'waitlist_free' ? 'alerts.book' : 'alerts.view'),
  };
});
let timer: ReturnType<typeof setTimeout> | undefined;
function start() {
  clearTimeout(timer);
  if (!stays) timer = setTimeout(() => alerts.dismiss(props.item.id), FADES_AFTER_MS);
}
onMounted(start);
// A newer message in the same chat arrives in this card, and has its own 15 seconds.
watch(() => props.item, start);
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <div class="card">
    <div :role="stays ? 'alert' : 'status'" class="body">
      <strong class="block">{{ shown.title }}</strong>
      <span v-if="shown.subtitle" class="block text-sm" :class="{ preview: item.kind === 'message' }">{{ shown.subtitle }}</span>
    </div>
    <div class="actions">
      <v-btn color="secondary" variant="flat" :to="shown.link" @click="alerts.dismiss(item.id)">{{ shown.action }}</v-btn>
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
  border-radius: var(--radius-sm);
  box-shadow: 0 3px 10px rgb(0 0 0 / 0.25), 0 1px 3px rgb(0 0 0 / 0.2);
  pointer-events: auto;
}
.body {
  flex: 1;
  min-width: 0;
  color: var(--c-text);
  overflow-wrap: anywhere;
}
.preview {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.actions {
  display: flex;
  align-items: center;
  flex-shrink: 0;
}
</style>
