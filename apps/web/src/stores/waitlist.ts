import type { JoinWaitlistInput, WaitlistEntry } from '@bookpadel/shared';
import { defineStore } from 'pinia';
import { ref, shallowRef, watch } from 'vue';
import { waitlistApi } from '@/api/waitlist.ts';
import { useSessionStore } from './session.ts';

const byTime = (a: WaitlistEntry, b: WaitlistEntry) => a.date.localeCompare(b.date) || a.start - b.start || a.duration - b.duration;

/** The times the player waits for. `undefined` while unknown. */
export const useWaitlistStore = defineStore('waitlist', () => {
  const entries = shallowRef<WaitlistEntry[]>();
  const failed = ref(false);
  const session = useSessionStore();

  // Never show one player's list to the next one on the same device.
  watch(
    () => session.user?.id,
    () => {
      entries.value = undefined;
    },
    { flush: 'sync' },
  );

  async function load() {
    failed.value = false;
    const userId = session.user?.id;
    try {
      const loaded = await waitlistApi.list();
      if (session.user?.id === userId) entries.value = loaded;
    } catch {
      failed.value = true;
    }
  }

  async function join(input: JoinWaitlistInput) {
    const entry = await waitlistApi.join(input);
    entries.value = [...(entries.value ?? []).filter((item) => item.id !== entry.id), entry].sort(byTime);
  }

  async function leave(id: string) {
    await waitlistApi.leave(id);
    entries.value = entries.value?.filter((item) => item.id !== id);
  }

  const find = (clubId: string, date: string, start: number, duration: number) =>
    entries.value?.find((item) => item.clubId === clubId && item.date === date && item.start === start && item.duration === duration);

  return { entries, failed, load, join, leave, find };
});
