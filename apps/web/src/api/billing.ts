import type {
  BillingCompany,
  BillingDetails,
  BillingPerson,
  ClubInvoicingInput,
  ClubInvoicingResponse,
  CompanyInfo,
} from '@bookpadel/shared';
import { http } from './client.ts';

const details = (request: Promise<{ data: BillingDetails }>) => request.then(({ data }) => data);

export const billingApi = {
  get: () => details(http.get('/billing')),
  savePerson: (person: BillingPerson) => details(http.put('/billing/person', person)),
  saveCompany: (company: BillingCompany) => details(http.put('/billing/company', company)),
  removeCompany: () => details(http.delete('/billing/company')),
  findCompany: (cui: string) => http.get<CompanyInfo>(`/companies/${cui}`).then(({ data }) => data),
};

export const clubInvoicingApi = {
  get: () => http.get<ClubInvoicingResponse>('/club/invoicing').then(({ data }) => data),
  save: (input: ClubInvoicingInput) => http.put<ClubInvoicingResponse>('/club/invoicing', input).then(({ data }) => data),
};
