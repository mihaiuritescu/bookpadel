import type { Locale } from '@bookpadel/shared';
import { renderMail } from './email-templates.ts';

export const dataRequestMail = (locale: Locale, name: string, link: string) =>
  renderMail(
    locale,
    locale === 'ro'
      ? {
          subject: 'Cererea ta despre datele personale',
          greeting: `Salut, ${name}!`,
          body: 'Contul tău este suspendat, dar îți poți descărca datele sau șterge contul de la linkul de mai jos.',
          button: 'Deschide cererea',
          footer: 'Linkul este valabil 7 zile. Nu îl trimite nimănui: oricine îl are îți poate citi datele. Dacă nu ai cerut nimic, ignoră acest mesaj și nu se schimbă nimic.',
        }
      : {
          subject: 'Your request about your personal data',
          greeting: `Hi ${name},`,
          body: 'Your account is suspended, but with the link below you can download your data or delete the account.',
          button: 'Open the request',
          footer: 'The link works for 7 days. Do not send it to anyone: whoever has it can read your data. If you did not ask for anything, ignore this message and nothing changes.',
        },
    link,
  );

/** Instead of the registration link. The form itself answers like for everyone. */
export const addressBarredMail = (locale: Locale, name: string, link: string, contact: string | undefined) =>
  renderMail(
    locale,
    locale === 'ro'
      ? {
          subject: 'Nu putem crea un cont cu această adresă',
          greeting: `Salut, ${name}!`,
          body: 'Un cont cu această adresă a fost șters cât timp era suspendat, așa că pentru o perioadă adresa nu poate fi folosită pentru un cont nou.',
          button: 'Deschide BookPadel',
          footer: contact ? `Dacă nu ești de acord, scrie la ${contact}.` : 'Dacă nu ești de acord, scrie echipei BookPadel.',
        }
      : {
          subject: 'We cannot create an account with this address',
          greeting: `Hi ${name},`,
          body: 'An account with this address was deleted while it was suspended, so for a while the address cannot be used for a new account.',
          button: 'Open BookPadel',
          footer: contact ? `If you disagree, write to ${contact}.` : 'If you disagree, write to the BookPadel team.',
        },
    link,
  );
