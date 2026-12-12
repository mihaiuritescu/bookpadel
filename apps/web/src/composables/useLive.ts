import { onBeforeUnmount, onMounted } from 'vue';
import { useLiveStore, type LiveEvents } from '@/stores/live.ts';

/** Listens to something from the server while a component is on screen. */
export function useLive<E extends keyof LiveEvents>(event: E, handler: LiveEvents[E]): void {
  const live = useLiveStore();
  let stop = () => {};
  onMounted(() => {
    stop = live.on(event, handler);
  });
  onBeforeUnmount(() => stop());
}
