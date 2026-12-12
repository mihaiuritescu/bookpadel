import { ref } from 'vue';
import { useToastStore } from '@/stores/toast.ts';
import { useErrorText } from './useErrorText.ts';

/** Runs something on a button press: shows progress, then a message either way. */
export function useAction() {
  const toast = useToastStore();
  const { errorText } = useErrorText();
  const pending = ref(false);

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
      pending.value = false;
    }
  }

  return { pending, run };
}
