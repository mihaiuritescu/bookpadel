import { COUNTIES, SECTORS, type CompanyInfo, type County } from '@bookpadel/shared';
import { z } from 'zod';
import { AppError } from '../../errors.ts';

const text = z.string().nullish().transform((value) => fixLetters(value ?? '').trim());

const answerSchema = z.object({
  found: z.array(
    z.object({
      date_generale: z.object({ denumire: text, nrRegCom: text }),
      inregistrare_scop_Tva: z.object({ scpTVA: z.boolean() }),
      adresa_sediu_social: z.object({
        sdenumire_Strada: text,
        snumar_Strada: text,
        sdetalii_Adresa: text,
        sdenumire_Localitate: text,
        scod_JudetAuto: text,
      }),
    }),
  ),
});

/** The register still uses the Turkish letters with a cedilla. */
const fixLetters = (value: string) =>
  value.replace(/[şţŞŢ]/g, (letter) => ({ ş: 'ș', ţ: 'ț', Ş: 'Ș', Ţ: 'Ț' })[letter]!);

/**
 * Companies by number, from the tax office's public web service:
 * https://static.anaf.ro/static/10/Anaf/Informatii_R/Servicii_web/doc_WS_V9.txt
 * It only fills in a form, so people can correct whatever it says.
 */
export class CompanyRegister {
  constructor(
    private readonly url: string,
    private readonly log: { warn(details: object, message: string): void },
  ) {}

  async find(cui: string): Promise<CompanyInfo> {
    let found;
    try {
      const response = await fetch(`${this.url}/api/PlatitorTvaRest/v9/tva`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify([{ cui: Number(cui), data: new Date().toISOString().slice(0, 10) }]),
        signal: AbortSignal.timeout(10_000),
      });
      // An unknown number is a 404, with the same kind of answer.
      if (!response.ok && response.status !== 404) throw new Error(`Status ${response.status}`);
      [found] = answerSchema.parse(await response.json()).found;
    } catch (error) {
      this.log.warn({ err: error }, 'The company register did not answer');
      throw new AppError(502, 'company_lookup_failed');
    }
    if (!found) throw new AppError(404, 'company_not_found');

    const seat = found.adresa_sediu_social;
    const county = seat.scod_JudetAuto in COUNTIES ? (seat.scod_JudetAuto as County) : null;
    const place = seat.sdenumire_Localitate;
    return {
      cui,
      name: found.date_generale.denumire,
      regNumber: found.date_generale.nrRegCom || null,
      county,
      // "Sector 6 Mun. București"
      city: county === 'B' ? (SECTORS.find((sector) => place.startsWith(sector)) ?? '') : place.replace(/^Mun\. /, ''),
      address: [seat.sdenumire_Strada, seat.snumar_Strada && `nr. ${seat.snumar_Strada}`, seat.sdetalii_Adresa].filter(Boolean).join(', '),
      paysVat: found.inregistrare_scop_Tva.scpTVA,
    };
  }
}
