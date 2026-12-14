import { z } from 'zod';
import { COUNTIES, type County } from './constants.ts';

const text = (max: number) => z.string('required').trim().min(1, 'required').max(max, 'text_too_long');

const optionalText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z.string().trim().max(max, 'text_too_long').nullable(),
  );

/** The last digit of a Romanian company number is calculated from the others. */
export function isCui(digits: string): boolean {
  if (!/^[1-9]\d{1,9}$/.test(digits)) return false;
  const weights = [7, 5, 3, 2, 1, 7, 5, 3, 2];
  const body = digits.slice(0, -1).padStart(9, '0');
  const sum = weights.reduce((total, weight, i) => total + weight * Number(body[i]), 0);
  return ((sum * 10) % 11) % 10 === Number(digits.at(-1));
}

/** Kept as digits only. Whether "RO" goes in front depends on VAT, not on how it was typed. */
export const cuiSchema = z
  .string('required')
  .trim()
  .min(1, 'required')
  .transform((value) => value.replace(/[\s.]/g, '').replace(/^RO/i, ''))
  .refine(isCui, 'cui_invalid');

/** In Bucharest e-Factura wants the sector where other places have their name. */
export const SECTORS = ['Sector 1', 'Sector 2', 'Sector 3', 'Sector 4', 'Sector 5', 'Sector 6'];

const addressFields = {
  county: z.enum(Object.keys(COUNTIES) as [County, ...County[]], 'required'),
  city: text(80),
  address: text(200),
};
const hasSector = ({ county, city }: { county: County; city: string }) => county !== 'B' || SECTORS.includes(city);
const sectorIssue = { path: ['city'], message: 'sector_required' };

const companyFields = {
  cui: cuiSchema,
  name: text(150),
  /** Number in the trade register. Not every organisation has one. */
  regNumber: optionalText(40),
  ...addressFields,
};

/** The street is up to them: the place is enough for a private person. */
export const billingPersonSchema = z.object({ ...addressFields, address: optionalText(200) }).refine(hasSector, sectorIssue);
export type BillingPerson = z.infer<typeof billingPersonSchema>;

export const billingCompanySchema = z.object(companyFields).refine(hasSector, sectorIssue);
export type BillingCompany = z.infer<typeof billingCompanySchema>;

/** What a player saved for invoices. */
export interface BillingDetails {
  person: BillingPerson | null;
  company: BillingCompany | null;
}

/** An invoice is only made when someone asks for it. */
export const BILL_TO = ['none', 'person', 'company'] as const;
export type BillTo = (typeof BILL_TO)[number];

/** Who an invoice is for, as it was when they asked. */
export type InvoiceBuyer = ({ type: 'person'; name: string } & BillingPerson) | ({ type: 'company' } & BillingCompany);

/** From the tax office's public register. What it does not know is empty. */
export interface CompanyInfo {
  cui: string;
  name: string;
  regNumber: string | null;
  county: County | null;
  city: string;
  address: string;
}

/** How long after paying people can still ask. Later they talk to the club. */
export const INVOICE_REQUEST_DAYS = 30;
export const PDF_MAX_BYTES = 5 * 1024 * 1024;

export const invoiceRequestSchema = z.object({ billTo: z.enum(BILL_TO) });

export const INVOICE_KINDS = ['invoice', 'credit_note'] as const;
export type InvoiceKind = (typeof INVOICE_KINDS)[number];

/** Made by the club in its own software; we only know about it. */
export interface InvoiceDocument {
  /** Of the payment, or of the refund for a credit note. */
  id: string;
  kind: InvoiceKind;
  number: string;
  hasFile: boolean;
}

/** One of my payments for a match, and its invoice. */
export interface PlayerInvoice {
  paymentId: string;
  /** Paid and not given back. */
  amount: number;
  buyer: InvoiceBuyer | null;
  /** To ask for the first time. A request can be changed until the club has made the invoice. */
  canAsk: boolean;
  documents: InvoiceDocument[];
}

/** Something a club has to make, or has made. */
export interface ClubInvoice {
  id: string;
  kind: InvoiceKind;
  amount: number;
  buyer: InvoiceBuyer;
  paidAt: string;
  booking: { date: string; start: number; duration: number; courtName: string };
  /** The invoice a credit note belongs to. */
  invoiceNumber: string | null;
  document: InvoiceDocument | null;
  /** Changes when the buyer or the amount does, so nobody confirms what they have not seen. */
  version: string;
}

export interface ClubInvoicesResponse {
  todo: ClubInvoice[];
  done: ClubInvoice[];
}

export const issueInvoiceSchema = z.object({ number: text(40), version: z.string().max(64) });
export type IssueInvoiceInput = z.infer<typeof issueInvoiceSchema>;
