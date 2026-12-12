import { computed, ref, shallowReactive, watch } from 'vue';

/**
 * Loads data that depends on a choice, such as a day or a tab. What was loaded
 * before shows at once when people come back to it, and is refreshed quietly.
 * `data` is undefined only while something is loaded for the first time.
 */
export function useKeyedLoad<T>(key: () => string, fetch: (key: string) => Promise<T>) {
  const cache = shallowReactive(new Map<string, T>());
  const failed = ref(false);
  const newest = new Map<string, number>();
  let counter = 0;

  const data = computed(() => cache.get(key()));

  async function load(): Promise<void> {
    const wanted = key();
    const mine = ++counter;
    newest.set(wanted, mine);
    failed.value = false;
    try {
      const result = await fetch(wanted);
      // Answers can arrive out of order; an older one must not win.
      if (newest.get(wanted) === mine) cache.set(wanted, result);
    } catch {
      if (counter === mine) failed.value = true;
    }
  }

  /** For when a change already answered with the new data. */
  function set(value: T) {
    newest.set(key(), ++counter);
    cache.set(key(), value);
  }

  watch(key, load, { immediate: true });
  return { data, failed, load, set };
}
