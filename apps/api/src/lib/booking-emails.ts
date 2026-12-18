import type { InvoiceKind, Locale, PaymentMode } from '@bookpadel/shared';
import { renderMail } from './email-templates.ts';
import { nameIn } from './names.ts';

export interface BookingMailData {
  club: string;
  address: string;
  court: string;
  player: string;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  /** In bani. */
  price: number | null;
  freeCancelUntil: Date | null;
  reason?: string | null;
  paymentMode: PaymentMode;
  /** For cancelled bookings: what was paid online comes back. */
  isRefunded: boolean;
}

const languageTag: Record<Locale, string> = { ro: 'ro-RO', en: 'en-GB' };

function texts(locale: Locale, data: BookingMailData) {
  const format = (moment: Date, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(languageTag[locale], { timeZone: data.timezone, ...options }).format(moment);
  const day = (moment: Date) => format(moment, { weekday: 'long', day: 'numeric', month: 'long' });
  const time = (moment: Date) => format(moment, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return {
    when: `${day(data.startsAt)}, ${time(data.startsAt)}–${time(data.endsAt)}`,
    price:
      data.price === null ? '' : `${new Intl.NumberFormat(languageTag[locale]).format(data.price / 100)} lei`,
    cancelUntil: data.freeCancelUntil ? `${day(data.freeCancelUntil)}, ${time(data.freeCancelUntil)}` : '',
  };
}

const labels = {
  ro: { club: 'Club', court: 'Teren', when: 'Când', payment: 'Plată', price: 'Preț', priceWhole: 'Preț teren', player: 'Jucător', cancel: 'Anulare gratuită până', reason: 'Motiv' },
  en: { club: 'Club', court: 'Court', when: 'When', payment: 'Payment', price: 'Price', priceWhole: 'Court price', player: 'Player', cancel: 'Free cancellation until', reason: 'Reason' },
};

type Rows = [string, string][];

const paymentText: Record<Locale, Record<PaymentMode, string>> = {
  ro: { club: 'La club', full: 'Plătit online', split: 'Online, împărțit între jucători' },
  en: { club: 'At the club', full: 'Paid online', split: 'Online, split between the players' },
};

/** What happens to the money when a booking is cancelled. Empty when none was paid online. */
function refundText(locale: Locale, data: BookingMailData): string {
  if (data.paymentMode === 'club') return '';
  if (data.isRefunded) {
    return locale === 'ro'
      ? ' Ce ai plătit online se întoarce pe card, de obicei în 5–10 zile lucrătoare.'
      : ' What you paid online goes back to your card, usually within 5–10 working days.';
  }
  return locale === 'ro'
    ? ' Termenul de anulare gratuită trecuse, așa că plățile nu se returnează.'
    : ' The free cancellation deadline had passed, so payments are not returned.';
}

export function bookingConfirmedMail(locale: Locale, name: string, data: BookingMailData, link: string) {
  const { when, price, cancelUntil } = texts(locale, data);
  const label = labels[locale];
  const details: Rows = [
    [label.when, when],
    [label.club, `${data.club}, ${data.address}`],
    [label.court, data.court],
    [label.price, price],
    [label.payment, paymentText[locale][data.paymentMode]],
    [label.cancel, cancelUntil],
  ];
  return renderMail(
    locale,
    locale === 'ro'
      ? {
          subject: `Rezervare confirmată: ${when}`,
          greeting: `Salut, ${name}!`,
          body: 'Terenul este rezervat.',
          details,
          button: 'Vezi rezervarea',
          footer: 'Dacă nu mai poți ajunge, anulează din timp, ca terenul să fie liber pentru alții.',
        }
      : {
          subject: `Booking confirmed: ${when}`,
          greeting: `Hi ${name},`,
          body: 'The court is booked.',
          details,
          button: 'View booking',
          footer: 'If you cannot make it, cancel early so that others can use the court.',
        },
    link,
  );
}

export function bookingCancelledByClubMail(locale: Locale, name: string, data: BookingMailData, link: string) {
  const { when } = texts(locale, data);
  const label = labels[locale];
  const details: Rows = [
    [label.when, when],
    [label.club, data.club],
    [label.court, data.court],
    ...(data.reason ? ([[label.reason, data.reason]] as Rows) : []),
  ];
  return renderMail(
    locale,
    locale === 'ro'
      ? {
          subject: `Rezervare anulată de club: ${when}`,
          greeting: `Salut, ${name}!`,
          body: `Din păcate, ${data.club} a anulat rezervarea.${refundText(locale, data)}`,
          details,
          button: 'Vezi rezervarea',
          footer: 'Pentru detalii, vorbește direct cu clubul.',
        }
      : {
          subject: `Booking cancelled by the club: ${when}`,
          greeting: `Hi ${name},`,
          body: `Unfortunately ${data.club} cancelled the booking.${refundText(locale, data)}`,
          details,
          button: 'View booking',
          footer: 'For details, talk to the club directly.',
        },
    link,
  );
}

export function clubBookingMail(
  locale: Locale,
  event: 'created' | 'cancelled',
  name: string,
  data: BookingMailData,
  link: string,
) {
  const { when, price } = texts(locale, data);
  const label = labels[locale];
  const details: Rows = [
    [label.when, when],
    [label.court, data.court],
    [label.player, nameIn(locale, data.player)],
    [label.price, price],
    [label.payment, paymentText[locale][data.paymentMode]],
  ];
  const copy = {
    ro: {
      created: { subject: `Rezervare nouă: ${data.court}, ${when}`, body: 'Ai o rezervare nouă.' },
      cancelled: { subject: `Rezervare anulată: ${data.court}, ${when}`, body: 'Un jucător a anulat rezervarea. Terenul este din nou liber.' },
      greeting: `Salut, ${name}!`,
      button: 'Deschide calendarul',
      footer: `Primești acest mesaj pentru că administrezi ${data.club}.`,
    },
    en: {
      created: { subject: `New booking: ${data.court}, ${when}`, body: 'You have a new booking.' },
      cancelled: { subject: `Booking cancelled: ${data.court}, ${when}`, body: 'A player cancelled their booking. The court is free again.' },
      greeting: `Hi ${name},`,
      button: 'Open calendar',
      footer: `You get this message because you manage ${data.club}.`,
    },
  }[locale];
  const { greeting, button, footer } = copy;
  return renderMail(locale, { ...copy[event], greeting, details, button, footer }, link);
}

export function matchInviteMail(locale: Locale, name: string, data: BookingMailData, link: string) {
  const { when, price } = texts(locale, data);
  const label = labels[locale];
  const details: Rows = [
    [label.when, when],
    [label.club, `${data.club}, ${data.address}`],
    [label.court, data.court],
    [label.priceWhole, price],
  ];
  return renderMail(
    locale,
    locale === 'ro'
      ? {
          subject: `${nameIn(locale, data.player)} te invită la padel: ${when}`,
          greeting: `Salut, ${name}!`,
          body: `${nameIn(locale, data.player)} te invită la un meci.`,
          details,
          button: 'Răspunde la invitație',
          footer: 'Locurile se ocupă în ordinea răspunsurilor.',
        }
      : {
          subject: `${nameIn(locale, data.player)} invites you to play padel: ${when}`,
          greeting: `Hi ${name},`,
          body: `${nameIn(locale, data.player)} invites you to a match.`,
          details,
          button: 'Answer the invitation',
          footer: 'Spots go to whoever accepts first.',
        },
    link,
  );
}

export function matchAcceptedMail(locale: Locale, name: string, data: BookingMailData, link: string) {
  const { when } = texts(locale, data);
  const label = labels[locale];
  const details: Rows = [
    [label.when, when],
    [label.club, `${data.club}, ${data.address}`],
    [label.court, data.court],
  ];
  return renderMail(
    locale,
    locale === 'ro'
      ? {
          subject: `Ai fost acceptat la meci: ${when}`,
          greeting: `Salut, ${name}!`,
          body: `${nameIn(locale, data.player)} ți-a acceptat cererea. Joci!`,
          details,
          button: 'Vezi meciul',
          footer: 'Dacă nu mai poți ajunge, ieși din meci din timp, ca altcineva să îți ia locul.',
        }
      : {
          subject: `You are in: ${when}`,
          greeting: `Hi ${name},`,
          body: `${nameIn(locale, data.player)} accepted your request. You are playing!`,
          details,
          button: 'View match',
          footer: 'If you cannot make it, leave the match early so someone else can take your spot.',
        },
    link,
  );
}

export function matchCancelledMail(locale: Locale, name: string, data: BookingMailData, link: string) {
  const { when } = texts(locale, data);
  const label = labels[locale];
  const details: Rows = [
    [label.when, when],
    [label.club, data.club],
    [label.court, data.court],
  ];
  return renderMail(
    locale,
    locale === 'ro'
      ? {
          subject: `Meci anulat: ${when}`,
          greeting: `Salut, ${name}!`,
          body: `${nameIn(locale, data.player)} a anulat meciul.${refundText(locale, data)}`,
          details,
          button: 'Vezi detaliile',
          footer: 'Poți găsi alt meci în aplicație.',
        }
      : {
          subject: `Match cancelled: ${when}`,
          greeting: `Hi ${name},`,
          body: `${nameIn(locale, data.player)} cancelled the match.${refundText(locale, data)}`,
          details,
          button: 'View details',
          footer: 'You can find another match in the app.',
        },
    link,
  );
}

interface PaymentMailData extends BookingMailData {
  /** In bani. */
  amount: number;
  dueAt: Date | null;
  isOrganiser: boolean;
}

function paymentMail(
  locale: Locale,
  name: string,
  data: PaymentMailData,
  link: string,
  copy: Record<Locale, (amount: string, due: string) => { subject: string; body: string; button: string; footer: string }>,
) {
  const { when } = texts(locale, data);
  // Reuses the booking's formatting for the other amount and moment.
  const { price: amount, cancelUntil: due } = texts(locale, { ...data, price: data.amount, freeCancelUntil: data.dueAt });
  const label = labels[locale];
  const details: Rows = [
    [label.when, when],
    [label.club, data.club],
  ];
  const greeting = locale === 'ro' ? `Salut, ${name}!` : `Hi ${name},`;
  return renderMail(locale, { greeting, details, ...copy[locale](amount, due) }, link);
}

export const paymentChargedMail = (locale: Locale, name: string, data: PaymentMailData, link: string) =>
  paymentMail(locale, name, data, link, {
    ro: (amount) => ({
      subject: `Am luat ${amount} de pe card pentru meciul tău`,
      body: `Nu toți jucătorii și-au plătit partea până la termen, așa că am luat restul de ${amount} de pe cardul cu care ai rezervat.`,
      button: 'Vezi meciul',
      footer: 'Terenul este plătit integral. Ceilalți îți pot da partea lor direct.',
    }),
    en: (amount) => ({
      subject: `We charged ${amount} to your card for your match`,
      body: `Not every player paid their part in time, so we charged the remaining ${amount} to the card you booked with.`,
      button: 'View match',
      footer: 'The court is fully paid. The others can settle their part with you directly.',
    }),
  });

export const paymentFailedMail = (locale: Locale, name: string, data: PaymentMailData, link: string) =>
  paymentMail(locale, name, data, link, {
    ro: (amount) => ({
      subject: `Mai ai de plătit ${amount} pentru teren`,
      body: `Am încercat să luăm restul de ${amount} de pe cardul tău, dar plata nu a reușit. Plătește suma din pagina meciului, cu același card sau cu altul.`,
      button: `Plătește ${amount}`,
      footer: 'Până plătești, nu poți face rezervări noi.',
    }),
    en: (amount) => ({
      subject: `You still have ${amount} to pay for the court`,
      body: `We tried to charge the remaining ${amount} to your card, but the payment did not go through. Pay it from the match page, with the same card or another one.`,
      button: `Pay ${amount}`,
      footer: 'You cannot make new bookings until this is paid.',
    }),
  });

/** For admins. Goes to Stripe, because only there one can see whether the money was taken. */
export const chargeStuckMail = (locale: Locale, name: string, data: PaymentMailData, paymentId: string) =>
  paymentMail(locale, name, data, 'https://dashboard.stripe.com', {
    ro: (amount) => ({
      subject: `Nu putem lua ${amount} de pe un card salvat`,
      body: `Stripe nu acceptă cererea sau nu răspunde, deci nu pare să fie o problemă cu cardul. Verifică permisiunile cheii Stripe și jurnalul API-ului, unde plata are id-ul ${paymentId}.`,
      button: 'Deschide Stripe',
      footer: 'Cât timp se poate, încercăm din nou singuri, cel mult o zi. Apoi întrebăm Stripe dacă banii au fost luați și rugăm organizatorul să plătească doar dacă nu au fost.',
    }),
    en: (amount) => ({
      subject: `We cannot charge ${amount} to a saved card`,
      body: `Stripe does not accept the request or does not answer, so it does not look like a problem with the card. Check the permissions of the Stripe key and the API log, where the payment has the id ${paymentId}.`,
      button: 'Open Stripe',
      footer: 'We keep trying for as long as we can, at most a day. Then we ask Stripe whether the money was taken, and only ask the organiser to pay if it was not.',
    }),
  });

export const chargeUnknownMail = (locale: Locale, name: string, data: PaymentMailData, paymentId: string) =>
  paymentMail(locale, name, data, 'https://dashboard.stripe.com', {
    ro: (amount) => ({
      subject: `Nu știm dacă ${amount} au fost luați de pe un card salvat`,
      body: `Stripe nu ne spune cum s-a încheiat plata: ori nu răspunde, ori plata este încă în procesare. Caută în contul Stripe al clubului plata cu paymentId ${paymentId} în metadate și verifică jurnalul API-ului.`,
      button: 'Deschide Stripe',
      footer: 'Întrebăm din nou singuri, cel puțin o dată pe oră, până aflăm. Între timp organizatorul nu poate plăti restul, ca să nu plătească de două ori. Te rugăm să nu îi ceri banii până atunci.',
    }),
    en: (amount) => ({
      subject: `We do not know whether ${amount} was taken from a saved card`,
      body: `Stripe does not tell us how the payment ended: either it does not answer, or the payment is still processing. Look in the club's Stripe account for the payment with paymentId ${paymentId} in its metadata, and check the API log.`,
      button: 'Open Stripe',
      footer: 'We keep asking, at least once an hour, until we know. Meanwhile the organiser cannot pay the rest, so that they do not pay twice. Please do not ask them for the money until then.',
    }),
  });

export const refundFailedMail = (
  locale: Locale,
  name: string,
  data: PaymentMailData,
  link: string,
  reader: 'player' | 'club' | 'admin',
  about: { payer: string; phone: string },
) => {
  const { phone } = about;
  const payer = nameIn(locale, about.payer);
  return paymentMail(locale, name, data, link, {
    ro: (amount) =>
      ({
        player: {
          subject: `${amount} nu au ajuns înapoi pe cardul tău`,
          body: `Trebuia să primești înapoi ${amount}, dar banii nu au putut fi trimiși pe cardul cu care ai plătit. Am anunțat clubul, care trebuie să ți-i returneze altfel.`,
          button: 'Vezi rezervarea',
          footer: `Dacă nu te contactează clubul în câteva zile, sună la ${phone}.`,
        },
        club: {
          subject: `De returnat: ${amount} pentru ${payer}`,
          body: `${payer} trebuie să primească înapoi ${amount}, dar banii nu au putut fi trimiși pe card. Verifică în contul tău Stripe dacă îi poți returna de acolo. Dacă nu, returnează-i altfel, de exemplu prin transfer bancar.`,
          button: 'Vezi plățile',
          footer: 'Aplicația nu mai încearcă singură. Jucătorul știe că urmează să îl contactezi.',
        },
        admin: {
          subject: `Returnare eșuată: ${amount}, ${data.club}`,
          body: `${amount} nu au ajuns înapoi la ${payer}. Am anunțat jucătorul și clubul, care trebuie să returneze banii altfel.`,
          button: 'Vezi clubul',
          footer: 'Motivul este în Stripe, în contul clubului, sau în jurnalul API-ului.',
        },
      })[reader],
    en: (amount) =>
      ({
        player: {
          subject: `${amount} did not get back to your card`,
          body: `You should have received ${amount} back, but the money could not be sent to the card you paid with. We told the club, which has to return it another way.`,
          button: 'View booking',
          footer: `If the club does not contact you within a few days, call ${phone}.`,
        },
        club: {
          subject: `To be returned: ${amount} for ${payer}`,
          body: `${payer} should get ${amount} back, but the money could not be sent to the card. Check in your Stripe account whether you can refund it there. If not, return it another way, for example by bank transfer.`,
          button: 'View payments',
          footer: 'The app does not try again by itself. The player knows that you will contact them.',
        },
        admin: {
          subject: `Refund failed: ${amount}, ${data.club}`,
          body: `${amount} did not get back to ${payer}. We told the player and the club, which has to return the money another way.`,
          button: 'View club',
          footer: 'The reason is in Stripe, in the club’s account, or in the API log.',
        },
      })[reader],
  });
};

export type InvoiceNews = 'asked' | 'reminder' | 'changed' | 'withdrawn';

/** For the club. The buyer's details are only on the page, not in emails. */
export const invoiceAskedMail = (
  locale: Locale,
  name: string,
  data: PaymentMailData,
  link: string,
  about: { kind: InvoiceKind; buyer: string; invoiceNumber: string | null; news: InvoiceNews },
) =>
  paymentMail(locale, name, data, link, {
    ro: (amount) => {
      const prefix = { asked: '', reminder: 'Reamintire: ', changed: 'Cerere schimbată: ', withdrawn: 'Cerere retrasă: ' }[about.news];
      const asked =
        about.kind === 'invoice'
          ? `${about.buyer} a plătit online ${amount} și a cerut factură. Emite-o în programul tău de facturare, apoi notează numărul ei în BookPadel.`
          : `${amount} se întorc la ${about.buyer}, după ce ai emis factura ${about.invoiceNumber}. Emite documentul de corecție în programul tău de facturare, apoi notează numărul lui în BookPadel.`;
      const body = {
        asked,
        reminder: asked,
        changed: `Datele pentru factura de ${amount} s-au schimbat. Acum este pentru ${about.buyer}. Ia datele noi din BookPadel înainte să o emiți.`,
        withdrawn: `Cererea de factură de ${amount} pentru ${about.buyer} a fost retrasă. Nu mai trebuie să o emiți.`,
      }[about.news];
      return {
        subject: `${prefix}${about.kind === 'invoice' ? 'factură' : 'storno'} de ${amount} pentru ${about.buyer}`,
        body,
        button: about.news === 'withdrawn' ? 'Vezi facturile' : 'Vezi datele',
        footer: `Primești acest mesaj pentru că administrezi ${data.club}.`,
      };
    },
    en: (amount) => {
      const prefix = { asked: '', reminder: 'Reminder: ', changed: 'Request changed: ', withdrawn: 'Request withdrawn: ' }[about.news];
      const asked =
        about.kind === 'invoice'
          ? `${about.buyer} paid ${amount} online and asked for an invoice. Make it in your invoicing software, then enter its number in BookPadel.`
          : `${amount} is going back to ${about.buyer}, after you made invoice ${about.invoiceNumber}. Make the credit note in your invoicing software, then enter its number in BookPadel.`;
      const body = {
        asked,
        reminder: asked,
        changed: `The details for the invoice of ${amount} changed. It is now for ${about.buyer}. Get the new details from BookPadel before you make it.`,
        withdrawn: `The request for an invoice of ${amount} for ${about.buyer} was withdrawn. You no longer need to make it.`,
      }[about.news];
      return {
        subject: `${prefix}${about.kind === 'invoice' ? 'invoice' : 'credit note'} of ${amount} for ${about.buyer}`,
        body,
        button: about.news === 'withdrawn' ? 'View invoices' : 'View details',
        footer: `You get this message because you manage ${data.club}.`,
      };
    },
  });

export const invoiceIssuedMail = (
  locale: Locale,
  name: string,
  data: PaymentMailData,
  link: string,
  kind: InvoiceKind,
  number: string,
) =>
  paymentMail(locale, name, data, link, {
    ro: (amount) => ({
      subject: kind === 'invoice' ? `Factura ta de la ${data.club}: ${number}` : `Corecția facturii tale de la ${data.club}: ${number}`,
      body:
        kind === 'invoice'
          ? `Clubul a emis factura ${number}, pentru ${amount}.`
          : `Clubul a emis documentul de corecție ${number}, pentru cei ${amount} returnați.`,
      button: 'Vezi în BookPadel',
      footer: 'Dacă clubul a atașat documentul, îl descarci de acolo. Altfel, cere-l direct clubului.',
    }),
    en: (amount) => ({
      subject: kind === 'invoice' ? `Your invoice from ${data.club}: ${number}` : `Your credit note from ${data.club}: ${number}`,
      body:
        kind === 'invoice'
          ? `The club made invoice ${number}, for ${amount}.`
          : `The club made credit note ${number}, for the ${amount} that was returned.`,
      button: 'View in BookPadel',
      footer: 'If the club attached the document, you can download it there. Otherwise ask the club for it.',
    }),
  });

export const paymentReminderMail = (locale: Locale, name: string, data: PaymentMailData, link: string) =>
  paymentMail(locale, name, data, link, {
    ro: (amount, due) =>
      data.isOrganiser
        ? {
            subject: `${amount} încă neplătiți pentru meciul tău`,
            body: `Mai sunt de plătit ${amount}. Ce nu se plătește până ${due} se ia de pe cardul tău.`,
            button: 'Vezi cine a plătit',
            footer: 'Scrie-le în conversația meciului ca să le amintești.',
          }
        : {
            subject: `Plătește partea ta de teren: ${amount}`,
            body: `Poți plăti ${amount} în aplicație până ${due}. După aceea, partea ta se ia de pe cardul organizatorului.`,
            button: `Plătește ${amount}`,
            footer: 'Dacă nu mai poți ajunge, ieși din meci până la termen.',
          },
    en: (amount, due) =>
      data.isOrganiser
        ? {
            subject: `${amount} still unpaid for your match`,
            body: `${amount} is still missing. What is not paid by ${due} will be charged to your card.`,
            button: 'See who paid',
            footer: 'Write in the match chat to remind them.',
          }
        : {
            subject: `Pay your part of the court: ${amount}`,
            body: `You can pay ${amount} in the app until ${due}. After that your part is charged to the organiser.`,
            button: `Pay ${amount}`,
            footer: 'If you cannot make it, leave the match before then.',
          },
  });
