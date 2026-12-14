import { describe, expect, it } from 'vitest';
import { billingCompanySchema, billingPersonSchema, cuiSchema } from './invoices.ts';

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

  it('needs a street from companies only', () => {
    expect(billingPersonSchema.parse({ ...address, address: ' ' })).toMatchObject({ address: null });
    const company = { ...address, address: '', cui: '14399840', name: 'Firma SRL', regNumber: null };
    expect(fieldsOf(billingCompanySchema.safeParse(company))).toEqual({ address: 'required' });
  });

  it('works without a trade register number', () => {
    const company = { ...address, cui: 'RO14399840', name: 'Firma SRL', regNumber: ' ' };
    expect(billingCompanySchema.parse(company)).toMatchObject({ cui: '14399840', regNumber: null });
  });
});
