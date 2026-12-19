<script setup lang="ts">
import type { AppNotification, ChatMessage } from '@bookpadel/shared';
import { useRoute } from 'vue-router';
import { useLive } from '@/composables/useLive.ts';
import { useAlertsStore } from '@/stores/alerts.ts';
import { useSessionStore } from '@/stores/session.ts';
import LiveAlertCard from './LiveAlertCard.vue';

/** A notification that arrives while the app is open: visible, with the next step in one tap. A few at once. */
const alerts = useAlertsStore();
const session = useSessionStore();
const route = useRoute();
useLive('notification', (notification: AppNotification) => alerts.push(notification));
useLive('message', (message: ChatMessage) => {
  // Only what someone else wrote, and not in the chat that is open: it is on the screen already.
  if (!message.sender || message.sender.id === session.user?.id || message.event || message.isDeleted) return;
  const open = route.name === 'conversation' ? route.params.id === message.conversationId : route.name === 'message-player' && route.params.playerId === message.sender.id;
  if (!open) alerts.pushMessage(message);
});
</script>

<template>
  <TransitionGroup tag="div" name="alert" class="stack">
    <LiveAlertCard v-for="item in alerts.visible" :key="item.id" :item="item" />
  </TransitionGroup>
</template>

<style scoped>
/* Under the header, so that the menu and the bell stay in reach. The gaps between the cards let clicks through. */
.stack {
  position: fixed;
  top: 64px;
  left: 0;
  right: 0;
  z-index: 2400;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  pointer-events: none;
}
.alert-enter-active,
.alert-leave-active {
  transition: opacity 0.2s, transform 0.2s;
}
.alert-enter-from,
.alert-leave-to {
  opacity: 0;
  transform: translateY(-12px);
}
@media (prefers-reduced-motion: reduce) {
  .alert-enter-active,
  .alert-leave-active {
    transition: none;
  }
}
</style>
