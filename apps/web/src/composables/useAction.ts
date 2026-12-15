import { onScopeDispose, ref } from 'vue';
import { useToastStore } from '@/stores/toast.ts';
import { useErrorText } from './useErrorText.ts';

/** After this long the other page is not coming, for example because loading it was stopped. */
const LEAVING_MS = 30_000;

/** Runs something on a button press: shows progress, then a message either way. */
export function useAction() {
  const toast = useToastStore();
  const { errorText } = useErrorText();
  const pending = ref(false);
  let isLeaving = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function stay() {
    clearTimeout(timer);
    window.removeEventListener('pageshow', onPageShow);
    isLeaving = false;
    pending.value = false;
  }
  /** Only a page that was kept needs it. The end of a first load sends this event too. */
  function onPageShow(event: PageTransitionEvent) {
    if (event.persisted) stay();
  }
  onScopeDispose(stay);

  /**
   * For use inside `run`: goes to another site. The button keeps its progress until the
   * browser is gone, or shows this page again with its Back button.
   */
  function leaveTo(url: string) {
    isLeaving = true;
    window.addEventListener('pageshow', onPageShow);
    timer = setTimeout(stay, LEAVING_MS);
    location.assign(url);
  }

  /** Resolves to whether it worked. */
  async function run(action: () => Promise<unknown>, doneMessage: string): Promise<boolean> {
    if (pending.value) return false;
    pending.value = true;
    try {
      await action();
      toast.show(doneMessage);
      return true;
    } catch (error) {
      toast.show(errorText(error), 'error');
      return false;
    } finally {
      if (!isLeaving) pending.value = false;
    }
  }

  return { pending, run, leaveTo };
}
