import type { AppNotification, ChatMessage, NotificationType } from '@bookpadel/shared';
import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';

/** These wait for the player, because a free court is gone in minutes and the others need an answer. */
export const STAYS_UNTIL_CLOSED: readonly NotificationType[] = ['waitlist_free', 'match_invite', 'result_submitted'];
/** Every other one fades by itself after this long. */
export const FADES_AFTER_MS = 15_000;
/** More than this at once is a flood, and the bell has the rest. */
export const MAX_ALERTS = 10;
/** How many are on screen together; the others wait their turn. */
export const VISIBLE_ALERTS = 3;

/** A notification, or a chat message from someone else. */
export type AlertItem =
  | { kind: 'notification'; id: string; notification: AppNotification }
  | { kind: 'message'; id: string; message: ChatMessage };

/** What the app shows when a notification arrives while it is open: a few at a time, in the order they came. */
export const useAlertsStore = defineStore('alerts', () => {
  const queue = ref<AlertItem[]>([]);
  /** The bell's list is open and shows it already. */
  const isBellOpen = ref(false);

  const visible = computed(() => queue.value.slice(0, VISIBLE_ALERTS));
  const staysUntilClosed = (item: AlertItem) => item.kind === 'notification' && STAYS_UNTIL_CLOSED.includes(item.notification.type);

  function add(item: AlertItem, replaces?: (other: AlertItem) => boolean) {
    const isSeen = (other: AlertItem) =>
      other.id === item.id && (item.kind !== 'message' || (other.kind === 'message' && other.message.id === item.message.id));
    if (isBellOpen.value || queue.value.some(isSeen)) return;
    const next = [...queue.value];
    // A new message in a chat that already has an alert takes its place, so that one chat does not fill the queue.
    const same = replaces ? next.findIndex(replaces) : -1;
    if (same === -1) next.push(item);
    else next[same] = item;
    // What was asked of the player is kept over what only informs; the ones on screen are never taken away.
    while (next.length > MAX_ALERTS) {
      const drop = next.findIndex((other, index) => index >= VISIBLE_ALERTS && !staysUntilClosed(other));
      next.splice(drop === -1 ? VISIBLE_ALERTS : drop, 1);
    }
    queue.value = next;
  }

  const push = (notification: AppNotification) => add({ kind: 'notification', id: notification.id, notification });
  const pushMessage = (message: ChatMessage) =>
    add(
      // The same id for the whole chat: its card changes in place, with no card leaving and another coming.
      { kind: 'message', id: `chat-${message.conversationId}`, message },
      (other) => other.kind === 'message' && other.message.conversationId === message.conversationId,
    );

  function dismiss(id: string) {
    queue.value = queue.value.filter((item) => item.id !== id);
  }

  /** Nobody needs to be told what they are reading. */
  watch(isBellOpen, (open) => {
    if (open) queue.value = [];
  });

  return { visible, queue, isBellOpen, staysUntilClosed, push, pushMessage, dismiss };
});
