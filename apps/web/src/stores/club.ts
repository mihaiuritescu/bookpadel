import type { ClubDetails } from '@bookpadel/shared';
import { defineStore } from 'pinia';
import { ref, watch } from 'vue';
import { clubApi } from '@/api/clubs.ts';
import { useSessionStore } from './session.ts';

/** The logged-in owner's club. `undefined` while unknown, `null` when there is none yet. */
export const useClubStore = defineStore('club', () => {
  const club = ref<ClubDetails | null>();
  const session = useSessionStore();

  // Never show one account's club to the next one on the same device.
  watch(
    () => session.user?.id,
    () => {
      club.value = undefined;
    },
    { flush: 'sync' },
  );

  /** Every API call answers with the whole updated club. */
  async function apply(request: Promise<ClubDetails | null>) {
    club.value = await request;
  }

  const load = () => apply(clubApi.get());

  return { club, load, apply };
});
