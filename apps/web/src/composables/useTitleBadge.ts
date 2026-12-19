import { onBeforeUnmount, onMounted, watch } from 'vue';
import { useLiveStore } from '@/stores/live.ts';

const PREFIX = /^\(\d+\+?\) /;

/** "(2) Home · BookPadel" in the tab while there is something unread, also on a tab out of sight. */
export function useTitleBadge() {
  const live = useLiveStore();
  let observer: MutationObserver | undefined;

  function apply() {
    const count = live.counts.notifications;
    const plain = document.title.replace(PREFIX, '');
    const wanted = count > 0 ? `(${count > 99 ? '99+' : count}) ${plain}` : plain;
    if (document.title !== wanted) document.title = wanted;
  }

  onMounted(() => {
    // Every page sets its own title; this puts the number back in front.
    observer = new MutationObserver(apply);
    const title = document.querySelector('title');
    if (title) observer.observe(title, { childList: true, characterData: true, subtree: true });
    apply();
  });
  onBeforeUnmount(() => observer?.disconnect());
  watch(() => live.counts.notifications, apply);
}
