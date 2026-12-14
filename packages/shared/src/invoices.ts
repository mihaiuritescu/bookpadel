import { z } from 'zod';
import { COUNTIES, type County } from './constants.ts';

const text = (max: number) => z.string('required').trim().min(1, 'required').max(max, 'text_too_long');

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
  regNumber: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z.string().trim().max(40, 'text_too_long').nullable(),
  ),
  ...addressFields,
};

export const billingPersonSchema = z.object(addressFields).refine(hasSector, sectorIssue);
export type BillingPerson = z.infer<typeof billingPersonSchema>;

export const billingCompanySchema = z.object(companyFields).refine(hasSector, sectorIssue);
export type BillingCompany = z.infer<typeof billingCompanySchema>;

/** What a player saved for invoices. */
export interface BillingDetails {
  person: BillingPerson | null;
  company: BillingCompany | null;
}

export const BILL_TO = ['person', 'company'] as const;
export type BillTo = (typeof BILL_TO)[number];

/** Who an invoice is for, frozen when the payment starts. */
export type InvoiceBuyer = ({ type: 'person'; name: string } & BillingPerson) | ({ type: 'company' } & BillingCompany);

export const VAT_RATES = [21, 11] as const;

export const clubInvoicingSchema = z
  .object({
    ...companyFields,
    paysVat: z.boolean(),
    vatRate: z.literal(VAT_RATES, 'required').nullable(),
    series: z
      .string('required')
      .trim()
      .min(1, 'required')
      .transform((value) => value.toUpperCase())
      .pipe(z.string().regex(/^[A-Z0-9-]{1,10}$/, 'series_invalid')),
    /** Not 1 for clubs that used the series before. */
    nextNumber: z.number('number_invalid').int('number_invalid').min(1, 'number_invalid').max(99_999_999, 'number_invalid'),
  })
  .refine(hasSector, sectorIssue)
  .refine((value) => !value.paysVat || value.vatRate !== null, { path: ['vatRate'], message: 'required' });
export type ClubInvoicingInput = z.infer<typeof clubInvoicingSchema>;

export interface ClubInvoicingResponse {
  details: ClubInvoicingInput | null;
  /** Payments give invoices. */
  isActive: boolean;
}

/** From the tax office's public register. What it does not know is empty. */
export interface CompanyInfo {
  cui: string;
  name: string;
  regNumber: string | null;
  county: County | null;
  city: string;
  address: string;
  paysVat: boolean;
}
