import { COUNTIES, type BillingCompany, type BillingPerson } from '@bookpadel/shared';

type Buyer = { name: string } & (BillingPerson | BillingCompany);

/** A buyer as lines of text, as they would stand on an invoice. */
export function buyerLines(buyer: Buyer): string[] {
  const numbers = 'cui' in buyer ? [`CUI ${buyer.cui}`, buyer.regNumber].filter(Boolean).join(', ') : '';
  const address = [buyer.address, buyer.city, COUNTIES[buyer.county]].filter(Boolean).join(', ');
  return [buyer.name, numbers, address].filter(Boolean);
}
