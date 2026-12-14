import { describe, expect, it } from 'vitest';
import { billingCompanySchema, billingPersonSchema, clubInvoicingSchema, cuiSchema } from './invoices.ts';

describe('company number', () => {
  it.each(['14399840', 'RO14399840', 'ro 14399840', ' RO 143.998.40 '])('reads %s', (value) =>
    expect(cuiSchema.parse(value)).toBe('14399840'),
  );
  it.each(['14399841', '1', '0', '12345678901', 'RO', 'abc', '1439984O'])('refuses %s', (value) =>
    expect(cuiSchema.safeParse(value).success).toBe(false),
  );
});

const fieldsOf = (result: { error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  Object.fromEntries((result.error?.issues ?? []).map((issue) => [issue.path.join('.'), issue.message]));

describe('address', () => {
  const address = { county: 'CJ', city: 'Cluj-Napoca', address: 'Str. Exemplu 1' };

  it('needs the sector in Bucharest and only there', () => {
    expect(billingPersonSchema.parse(address)).toEqual(address);
    expect(fieldsOf(billingPersonSchema.safeParse({ ...address, county: 'B', city: 'București' }))).toEqual({ city: 'sector_required' });
    expect(billingPersonSchema.safeParse({ ...address, county: 'B', city: 'Sector 3' }).success).toBe(true);
  });

  it('works without a trade register number', () => {
    const company = { ...address, cui: 'RO14399840', name: 'Firma SRL', regNumber: ' ' };
    expect(billingCompanySchema.parse(company)).toMatchObject({ cui: '14399840', regNumber: null });
  });
});

describe('invoicing of a club', () => {
  const club = {
    cui: '14399840', name: 'Club SRL', regNumber: null, county: 'CJ', city: 'Cluj-Napoca', address: 'Str. 1',
    paysVat: true, vatRate: 21, series: 'bp', nextNumber: 1,
  };

  it('needs a VAT rate only from those who pay VAT', () => {
    expect(clubInvoicingSchema.parse(club)).toMatchObject({ series: 'BP', vatRate: 21 });
    expect(fieldsOf(clubInvoicingSchema.safeParse({ ...club, vatRate: null }))).toEqual({ vatRate: 'required' });
    expect(clubInvoicingSchema.safeParse({ ...club, paysVat: false, vatRate: null }).success).toBe(true);
    expect(clubInvoicingSchema.safeParse({ ...club, vatRate: 19 }).success).toBe(false);
  });

  it.each(['', 'A B', 'SERIEPREALUNGA', 'ȘT'])('refuses the series "%s"', (series) =>
    expect(clubInvoicingSchema.safeParse({ ...club, series }).success).toBe(false),
  );
});
