import type { AdminDataAccount, ContactInfo, DataRequestDeleteInput, DeletionPlan } from '@bookpadel/shared';
import { http } from './client.ts';

export const dataRequestApi = {
  contact: () => http.get<ContactInfo>('/contact').then(({ data }) => data),
  plan: (token: string) => http.post<DeletionPlan>('/data-request', { token }).then(({ data }) => data),
  prepareExport: (token: string) => http.post('/data-request/export', { token }),
  exportUrl: '/api/data-request/export',
  /** Longer than others: it first closes open payment pages at Stripe. */
  remove: (input: DataRequestDeleteInput) => http.post('/data-request/delete', input, { timeout: 90_000 }),
};

export const adminDataRequestApi = {
  lookUp: (email: string) => http.post<AdminDataAccount>('/admin/data-requests/lookup', { email }).then(({ data }) => data),
  sendLink: (email: string) => http.post('/admin/data-requests/link', { email }),
  allow: (email: string) => http.post('/admin/data-requests/allow', { email }),
};
