import type { Locale } from '@bookpadel/shared';
import { renderMail } from './email-templates.ts';

/**
 * The last one to that address. It has to say what is kept and until when (GDPR articles 12 and
 * 13), so it changes together with the periods.
 */
export function accountDeletedMail(
  locale: Locale,
  name: string,
  link: string,
  {
    hasPayments,
    hidesMessages,
    wasSuspended,
    wasUnused,
    contact,
  }: { hasPayments: boolean; hidesMessages: boolean; wasSuspended: boolean; wasUnused: boolean; contact: string | undefined },
) {
  const say = (ro: string, en: string) => (locale === 'ro' ? ro : en);
  const details: [string, string][] = [
    ...(hasPayments
      ? ([
          [
            say('Numele, emailul și plățile tale', 'Your name, email and payments'),
            say(
              'păstrate separat 3 ani de la ultimul meci, ultima plată sau returnare, pentru eventuale pretenții',
              'kept apart for 3 years after the last match, payment or refund, for possible claims',
            ),
          ],
          [
            say('Facturile cerute și sumele plătite', 'Requested invoices and amounts paid'),
            say(
              '5 ani de la 1 iulie a anului următor plății, sumele fără numele tău',
              '5 years from 1 July of the year after the payment, the amounts without your name',
            ),
          ],
        ] as [string, string][])
      : []),
    [
      say('Mesajele tale', 'Your messages'),
      hidesMessages
        ? say('ascunse acum, șterse după 30 de zile', 'hidden now, erased after 30 days')
        : say(
            'rămân fără numele tău cât timp cineva din conversație mai are cont',
            'stay without your name while someone in the conversation has an account',
          ),
    ],
    ...(wasSuspended
      ? ([
          [
            say('Adresa ta, ca amprentă', 'Your address, as a fingerprint'),
            say(
              'cu motivul, până la 3 ani: contul era suspendat, așa că adresa nu poate fi folosită pentru unul nou',
              'with the reason, up to 3 years: the account was suspended, so the address cannot be used for a new one',
            ),
          ],
        ] as [string, string][])
      : []),
    [say('Sesizările', 'Reports'), say('până la 6 luni după închiderea lor', 'until 6 months after they are closed')],
  ];
  return renderMail(
    locale,
    {
      subject: say('Contul tău BookPadel a fost șters', 'Your BookPadel account was deleted'),
      greeting: say(`Salut, ${name}!`, `Hi ${name},`),
      body: wasUnused
        ? say(
            'Ți-am șters contul și profilul, pentru că nu l-ai folosit de 3 ani și nu ne-ai răspuns la avertisment. Ștergerea nu poate fi anulată, dar îți poți face oricând un cont nou. Iată ce se mai păstrează:',
            'We deleted your account and profile because it was not used for 3 years and the warning we sent was not answered. This cannot be undone, but you can make a new account any time. This is what is still kept:',
          )
        : say(
            'Ți-am șters contul și profilul. Rezervările viitoare se anulează și meciurile viitoare se părăsesc după regulile obișnuite. Ștergerea nu poate fi anulată. Iată ce se mai păstrează:',
            'We deleted your account and profile. Upcoming bookings are cancelled and upcoming matches left by the usual rules. This cannot be undone. This is what is still kept:',
          ),
      details,
      button: say('Deschide BookPadel', 'Open BookPadel'),
      footer: contact
        ? say(
            `Dacă nu ai șters tu contul sau ai întrebări despre datele tale, scrie la ${contact}. Poți depune și o plângere la ANSPDCP (dataprotection.ro).`,
            `If you did not delete the account or have questions about your data, write to ${contact}. You can also complain to the Romanian data protection authority, ANSPDCP (dataprotection.ro).`,
          )
        : say(
            'Dacă nu ai șters tu contul sau ai întrebări despre datele tale, scrie echipei BookPadel. Poți depune și o plângere la ANSPDCP (dataprotection.ro).',
            'If you did not delete the account or have questions about your data, write to the BookPadel team. You can also complain to the Romanian data protection authority, ANSPDCP (dataprotection.ro).',
          ),
    },
    link,
  );
}

/** Money that settled after the account was deleted. Those people cannot log in, so nothing here points into the app. */
export type SettlementNews =
  | { kind: 'charged' | 'charge_failed' | 'refund_failed' }
  | { kind: 'invoice_issued'; number: string };

export function settlementMail(
  locale: Locale,
  name: string,
  link: string,
  news: SettlementNews,
  about: { club: string; phone: string; amount: string; when: string },
) {
  const say = (ro: string, en: string) => (locale === 'ro' ? ro : en);
  const { club, phone, amount, when } = about;
  const copy = {
    charged: {
      subject: say(`${amount} luați de pe cardul tău`, `${amount} charged to your card`),
      body: say(
        `Pentru o rezervare făcută înainte să îți ștergi contul am luat ${amount} de pe cardul salvat, adică partea rămasă neplătită.`,
        `For a booking made before you deleted your account, we charged the unpaid rest of ${amount} to your saved card.`,
      ),
    },
    charge_failed: {
      subject: say(`${amount} de plătit către ${club}`, `${amount} to pay to ${club}`),
      body: say(
        `Pentru o rezervare făcută înainte să îți ștergi contul au rămas de plată ${amount}, iar cardul salvat nu a putut fi folosit. Plătește direct clubului.`,
        `For a booking made before you deleted your account, ${amount} is still owed and the saved card could not be used. Please pay the club directly.`,
      ),
    },
    refund_failed: {
      subject: say(`${amount} nu au ajuns înapoi pe cardul tău`, `${amount} did not get back to your card`),
      body: say(
        `Trebuia să primești înapoi ${amount}, dar banii nu au putut fi trimiși pe card. Am anunțat clubul, care trebuie să ți-i returneze altfel.`,
        `You should have received ${amount} back, but the money could not be sent to the card. We told the club, which has to return it another way.`,
      ),
    },
    invoice_issued: {
      subject: say(`Document de la ${club}`, `Document from ${club}`),
      body: say(
        `Clubul a emis documentul de facturare ${news.kind === 'invoice_issued' ? news.number : ''}, pentru ${amount}. Cere-l direct clubului.`,
        `The club made billing document ${news.kind === 'invoice_issued' ? news.number : ''}, for ${amount}. Please ask the club for it.`,
      ),
    },
  }[news.kind];
  return renderMail(
    locale,
    {
      ...copy,
      greeting: say(`Salut, ${name}!`, `Hi ${name},`),
      details: [
        [say('Club', 'Club'), club],
        [say('Când', 'When'), when],
        [say('Telefon club', 'Club phone'), phone],
      ],
      button: say('Deschide BookPadel', 'Open BookPadel'),
      footer: say(
        'Primești acest mesaj doar pentru că plata aceasta era în curs când ți-ai șters contul.',
        'You only get this message because this payment was unfinished when you deleted your account.',
      ),
    },
    link,
  );
}

/** A month before an account nobody used for 3 years is deleted. Logging in is all it takes to keep it. */
export function unusedWarningMail(locale: Locale, name: string, link: string, deletionDate: string, contact: string | undefined) {
  const say = (ro: string, en: string) => (locale === 'ro' ? ro : en);
  return renderMail(
    locale,
    {
      subject: say('Contul tău BookPadel va fi șters', 'Your BookPadel account will be deleted'),
      greeting: say(`Salut, ${name}!`, `Hi ${name},`),
      body: say(
        `Nu ai folosit contul de 3 ani. Îl ștergem pe ${deletionDate}, ca să nu păstrăm datele tale fără rost. Ca să îl păstrezi, intră în cont înainte de această dată: nu trebuie să faci nimic altceva.`,
        `You have not used your account for 3 years. We will delete it on ${deletionDate}, so that we do not keep your data for no reason. To keep it, log in before that date: nothing else is needed.`,
      ),
      details: [
        [say('Ce se șterge', 'What is deleted'), say('profilul, poza, prietenii, favoritele, notificările', 'profile, photo, friends, favourites, notifications')],
        [
          say('Mesajele tale', 'Your messages'),
          say('rămân fără numele tău cât timp cineva din conversație mai are cont', 'stay without your name while someone in the conversation has an account'),
        ],
        [
          say('Plățile online', 'Online payments'),
          say('se păstrează separat, pentru termenele legale, după ștergere', 'are kept apart for the legal periods after deletion'),
        ],
      ],
      button: say('Intră în cont', 'Log in'),
      footer: contact
        ? say(`Întrebări despre datele tale: ${contact}.`, `Questions about your data: ${contact}.`)
        : say('Întrebări despre datele tale: scrie echipei BookPadel.', 'Questions about your data: write to the BookPadel team.'),
    },
    link,
  );
}
