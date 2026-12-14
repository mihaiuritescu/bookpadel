import type {
  BillingCompany,
  BillingDetails,
  BillingPerson,
  BillTo,
  ClubInvoicesResponse,
  CompanyInfo,
  IssueInvoiceInput,
  PlayerInvoice,
} from '@bookpadel/shared';
import { http } from './client.ts';

const details = (request: Promise<{ data: BillingDetails }>) => request.then(({ data }) => data);
const mine = (request: Promise<{ data: { invoices: PlayerInvoice[] } }>) => request.then(({ data }) => data.invoices);
const club = (request: Promise<{ data: ClubInvoicesResponse }>) => request.then(({ data }) => data);

export const billingApi = {
  get: () => details(http.get('/billing')),
  savePerson: (person: BillingPerson) => details(http.put('/billing/person', person)),
  saveCompany: (company: BillingCompany) => details(http.put('/billing/company', company)),
  removeCompany: () => details(http.delete('/billing/company')),
  findCompany: (cui: string) => http.get<CompanyInfo>(`/billing/companies/${cui}`).then(({ data }) => data),
};

/** The logged-in player's own. */
export const invoiceApi = {
  ofBooking: (booking: string) => mine(http.get('/invoices', { params: { booking } })),
  ask: (paymentId: string, billTo: BillTo) => mine(http.put(`/invoices/${paymentId}`, { billTo })),
  fileUrl: (id: string) => `/api/invoices/${id}/file`,
};

/** What the logged-in owner's club was asked for. */
export const clubInvoiceApi = {
  list: () => club(http.get('/club/invoices')),
  issue: (id: string, input: IssueInvoiceInput) => club(http.put(`/club/invoices/${id}`, input)),
  attach: (id: string, file: File) => club(http.putForm(`/club/invoices/${id}/file`, { file })),
  fileUrl: (id: string) => `/api/club/invoices/${id}/file`,
};
