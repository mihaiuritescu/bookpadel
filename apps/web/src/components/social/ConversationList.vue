<script setup lang="ts">
import { formatTime, type Conversation } from '@bookpadel/shared';
import { mdiTennisBall } from '@mdi/js';
import { useI18n } from 'vue-i18n';
import Skel from '@/components/Skel.vue';
import UserAvatar from '@/components/UserAvatar.vue';
import { usePersonName } from '@/composables/usePersonName.ts';
import { useFormat } from '@/composables/useFormat.ts';
import { useSessionStore } from '@/stores/session.ts';

defineProps<{
  /** Without it, placeholders are shown. */
  conversations?: Conversation[];
}>();
const session = useSessionStore();
const { t } = useI18n();
const { shortDay, ago } = useFormat();
const { fullNameOf, firstNameOf } = usePersonName();

/** The date comes first: people often play at the same club. */
function title(item: Conversation) {
  if (item.other) return fullNameOf(item.other);
  return item.match ? `${shortDay(item.match.date)}, ${formatTime(item.match.start)}, ${item.match.clubName}` : '';
}
function preview(item: Conversation) {
  const last = item.lastMessage;
  if (item.request === 'received') return t('messages.request');
  if (!last) return t('messages.first');
  if (last.event) return t(`messages.events.${last.event}`, { name: firstNameOf(last.sender) });
  if (last.sender?.id === session.user?.id) return t('messages.you', { text: last.body });
  const text = last.isDeleted ? t('messages.deleted') : last.body;
  return item.match ? `${firstNameOf(last.sender)}: ${text}` : text;
}
</script>

<template>
  <ul>
    <template v-if="!conversations">
      <li v-for="row in 6" :key="row" class="item">
        <Skel width="48px" height="48px" class="shrink-0 rounded-full!" />
        <span class="min-w-0 grow"><strong class="block"><Skel width="60%" /></strong><span class="block"><Skel width="85%" /></span></span>
      </li>
    </template>
    <li v-for="item in conversations" :key="item.id">
      <RouterLink :to="{ name: 'conversation', params: { id: item.id } }" class="item" :class="{ unread: item.unread > 0 }">
        <UserAvatar v-if="item.other" :user="item.other" :size="48" />
        <span v-else class="match-icon"><v-icon :icon="mdiTennisBall" /></span>
        <span class="min-w-0 grow">
          <span class="flex items-baseline gap-2">
            <strong class="line grow">{{ title(item) }}</strong>
            <span v-if="item.lastMessage" class="shrink-0 text-xs text-muted">{{ ago(item.lastMessage.createdAt) }}</span>
          </span>
          <span class="flex items-center gap-2">
            <span class="line preview grow">{{ preview(item) }}</span>
            <span v-if="item.unread > 0" class="count">{{ item.unread }}</span>
          </span>
        </span>
      </RouterLink>
    </li>
  </ul>
</template>

<style scoped>
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border-radius: var(--radius-md);
  color: inherit;
  text-decoration: none;
}
a.item:hover {
  background: var(--c-surface-variant);
}
a.item.router-link-active {
  background: var(--c-surface-strong);
}
a.item:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: -3px;
}
.line {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.preview {
  color: var(--c-text-muted);
}
.unread .preview {
  color: var(--c-text);
  font-weight: 600;
}
.count {
  min-width: 20px;
  padding: 0 6px;
  border-radius: var(--radius-pill);
  background: var(--c-brand);
  color: var(--c-on-brand);
  font-size: 0.75rem;
  font-weight: 700;
  line-height: 20px;
  text-align: center;
}
.match-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: var(--c-ball);
  color: var(--c-on-ball);
}
</style>
