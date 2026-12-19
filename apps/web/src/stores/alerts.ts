import type { AppNotification, NotificationType } from '@bookpadel/shared';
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

/** What the app shows when a notification arrives while it is open: a few at a time, in the order they came. */
export const useAlertsStore = defineStore('alerts', () => {
  const queue = ref<AppNotification[]>([]);
  /** The bell's list is open and shows it already. */
  const isBellOpen = ref(false);

  const visible = computed(() => queue.value.slice(0, VISIBLE_ALERTS));
  const staysUntilClosed = (item: AppNotification) => STAYS_UNTIL_CLOSED.includes(item.type);

  function push(item: AppNotification) {
    if (isBellOpen.value || queue.value.some((other) => other.id === item.id)) return;
    const next = [...queue.value, item];
    // What was asked of the player is kept over what only informs; the ones on screen are never taken away.
    while (next.length > MAX_ALERTS) {
      const drop = next.findIndex((other, index) => index >= VISIBLE_ALERTS && !staysUntilClosed(other));
      next.splice(drop === -1 ? VISIBLE_ALERTS : drop, 1);
    }
    queue.value = next;
  }

  function dismiss(id: string) {
    queue.value = queue.value.filter((item) => item.id !== id);
  }

  /** Nobody needs to be told what they are reading. */
  watch(isBellOpen, (open) => {
    if (open) queue.value = [];
  });

  return { visible, queue, isBellOpen, staysUntilClosed, push, dismiss };
});
