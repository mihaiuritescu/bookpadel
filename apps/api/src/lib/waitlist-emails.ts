import type { Locale } from '@bookpadel/shared';
import { renderMail } from './email-templates.ts';

export interface WaitlistMailData {
  club: string;
  address: string;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
}

const languageTag: Record<Locale, string> = { ro: 'ro-RO', en: 'en-GB' };

/** A court was given back at a time the player waited for. It is not kept for them, and the email says so. */
export function waitlistFreeMail(locale: Locale, name: string, data: WaitlistMailData, link: string) {
  const format = (moment: Date, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(languageTag[locale], { timeZone: data.timezone, ...options }).format(moment);
  const day = format(data.startsAt, { weekday: 'long', day: 'numeric', month: 'long' });
  const time = (moment: Date) => format(moment, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const when = `${day}, ${time(data.startsAt)}–${time(data.endsAt)}`;
  return renderMail(
    locale,
    locale === 'ro'
      ? {
          subject: `S-a eliberat un teren: ${when}`,
          greeting: `Salut, ${name}!`,
          body: 'Un teren s-a eliberat la ora pe care o așteptai.',
          details: [
            ['Când', when],
            ['Club', `${data.club}, ${data.address}`],
          ],
          button: 'Rezervă acum',
          footer:
            'Terenul nu este ținut pentru tine: îl primește cine rezervă primul, iar și alți jucători de pe listă au fost anunțați. Dacă nu mai vrei notificări, scoate-te de pe listă din aplicație.',
        }
      : {
          subject: `A court is free: ${when}`,
          greeting: `Hi ${name},`,
          body: 'A court has become free at the time you were waiting for.',
          details: [
            ['When', when],
            ['Club', `${data.club}, ${data.address}`],
          ],
          button: 'Book now',
          footer:
            'The court is not kept for you: whoever books first gets it, and other players on the list were told too. If you no longer want these, remove yourself from the list in the app.',
        },
    link,
  );
}
