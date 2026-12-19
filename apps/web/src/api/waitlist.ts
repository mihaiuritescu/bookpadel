import type { JoinWaitlistInput, WaitlistEntry } from '@bookpadel/shared';
import { http } from './client.ts';

export const waitlistApi = {
  list: () => http.get<{ entries: WaitlistEntry[] }>('/waitlist').then(({ data }) => data.entries),
  join: (input: JoinWaitlistInput) => http.post<{ entry: WaitlistEntry }>('/waitlist', input).then(({ data }) => data.entry),
  leave: (id: string) => http.delete(`/waitlist/${id}`),
};
