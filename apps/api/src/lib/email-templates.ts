import type { Locale } from '@bookpadel/shared';
import type { Mail } from './mailer.ts';

interface Content {
  subject: string;
  greeting: string;
  body: string;
  /** Label and value pairs, shown as a small table. */
  details?: [string, string][];
  button: string;
  footer: string;
}

const completeRegistration: Record<Locale, (name: string) => Content> = {
  ro: (name) => ({
    subject: 'Finalizează crearea contului',
    greeting: `Salut, ${name}!`,
    body: 'Mai ai un pas: alege o parolă și contul tău BookPadel este gata.',
    button: 'Alege parola',
    footer: 'Linkul este valabil 24 de ore. Dacă nu ai cerut un cont, ignoră acest mesaj și nu se va crea niciunul.',
  }),
  en: (name) => ({
    subject: 'Finish creating your account',
    greeting: `Hi ${name},`,
    body: 'One step left: choose a password and your BookPadel account is ready.',
    button: 'Choose password',
    footer: 'The link works for 24 hours. If you did not ask for an account, ignore this message and none will be created.',
  }),
};

const accountExists: Record<Locale, (name: string) => Content> = {
  ro: (name) => ({
    subject: 'Ai deja un cont BookPadel',
    greeting: `Salut, ${name}!`,
    body: 'Cineva a încercat să creeze un cont cu această adresă, dar tu ai deja unul. Intră în cont sau, dacă ai uitat parola, alege alta din pagina de autentificare.',
    button: 'Intră în cont',
    footer: 'Dacă nu ai fost tu, nu trebuie să faci nimic. Contul tău nu a fost modificat.',
  }),
  en: (name) => ({
    subject: 'You already have a BookPadel account',
    greeting: `Hi ${name},`,
    body: 'Someone tried to create an account with this address, but you already have one. Log in or, if you forgot your password, choose a new one from the log in page.',
    button: 'Log in',
    footer: 'If this was not you, there is nothing to do. Your account was not changed.',
  }),
};

const resetPassword: Record<Locale, (name: string) => Content> = {
  ro: (name) => ({
    subject: 'Alege o parolă nouă',
    greeting: `Salut, ${name}!`,
    body: 'Ai cerut resetarea parolei. Apasă butonul de mai jos ca să alegi una nouă.',
    button: 'Alege parola nouă',
    footer: 'Linkul este valabil o oră. Dacă nu ai cerut resetarea, ignoră acest mesaj; parola rămâne neschimbată.',
  }),
  en: (name) => ({
    subject: 'Choose a new password',
    greeting: `Hi ${name},`,
    body: 'You asked to reset your password. Use the button below to choose a new one.',
    button: 'Choose new password',
    footer: 'The link works for one hour. If you did not ask for this, ignore this message; your password stays the same.',
  }),
};

const clubSubmitted: Record<Locale, (name: string, club: string) => Content> = {
  ro: (name, club) => ({
    subject: `Club nou de verificat: ${club}`,
    greeting: `Salut, ${name}!`,
    body: `Clubul „${club}” a cerut aprobarea.`,
    button: 'Verifică clubul',
    footer: 'Primești acest mesaj pentru că ești administrator BookPadel.',
  }),
  en: (name, club) => ({
    subject: `New club to review: ${club}`,
    greeting: `Hi ${name},`,
    body: `The club “${club}” asked for approval.`,
    button: 'Review club',
    footer: 'You get this message because you are a BookPadel admin.',
  }),
};

type ClubDecision = 'approve' | 'reject' | 'suspend';

const clubDecided: Record<Locale, Record<ClubDecision, (name: string, club: string, note: string) => Content>> = {
  ro: {
    approve: (name, club) => ({
      subject: `${club} a fost aprobat`,
      greeting: `Salut, ${name}!`,
      body: `Clubul „${club}” a fost aprobat pe BookPadel.`,
      button: 'Vezi clubul',
      footer: 'Poți modifica oricând terenurile, programul și prețurile.',
    }),
    reject: (name, club, note) => ({
      subject: `${club} are nevoie de modificări`,
      greeting: `Salut, ${name}!`,
      body: `Nu am putut aproba încă clubul „${club}”. Motiv: ${note}`,
      button: 'Modifică și trimite din nou',
      footer: 'După ce faci modificările, trimite clubul din nou spre aprobare.',
    }),
    suspend: (name, club, note) => ({
      subject: `${club} a fost suspendat`,
      greeting: `Salut, ${name}!`,
      body: `Clubul „${club}” nu mai este activ pe BookPadel. Motiv: ${note}`,
      button: 'Vezi clubul',
      footer: 'Datele clubului au rămas salvate.',
    }),
  },
  en: {
    approve: (name, club) => ({
      subject: `${club} was approved`,
      greeting: `Hi ${name},`,
      body: `The club “${club}” was approved on BookPadel.`,
      button: 'View club',
      footer: 'You can change courts, opening hours and prices at any time.',
    }),
    reject: (name, club, note) => ({
      subject: `${club} needs changes`,
      greeting: `Hi ${name},`,
      body: `We could not approve the club “${club}” yet. Reason: ${note}`,
      button: 'Make changes and send again',
      footer: 'When you are done, send the club for approval again.',
    }),
    suspend: (name, club, note) => ({
      subject: `${club} was suspended`,
      greeting: `Hi ${name},`,
      body: `The club “${club}” is no longer active on BookPadel. Reason: ${note}`,
      button: 'View club',
      footer: 'The club’s details are still saved.',
    }),
  },
};

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

export function renderMail(locale: Locale, content: Content, link: string): Omit<Mail, 'to'> {
  const e = escapeHtml;
  const details = content.details ?? [];
  const row = ([label, value]: [string, string]) =>
    `<tr><td style="padding:4px 16px 4px 0;color:#4d6157;vertical-align:top">${e(label)}</td><td style="padding:4px 0;font-weight:bold">${e(value)}</td></tr>`;
  const table = details.length > 0 ? `<table style="margin:0 0 24px;font-size:16px;border-collapse:collapse">${details.map(row).join('')}</table>` : '';
  return {
    subject: content.subject,
    text: `${content.greeting}\n\n${content.body}\n\n${details.map(([label, value]) => `${label}: ${value}\n`).join('')}${details.length > 0 ? '\n' : ''}${link}\n\n${content.footer}\n\nBookPadel`,
    html: `<!doctype html>
<html lang="${locale}">
<body style="margin:0;padding:32px 16px;background:#f1f6f2;font-family:Arial,Helvetica,sans-serif;color:#12251c">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:8px;padding:32px">
    <p style="margin:0 0 24px;font-size:20px;font-weight:bold;color:#0d5238">BookPadel</p>
    <p style="margin:0 0 12px;font-size:16px">${e(content.greeting)}</p>
    <p style="margin:0 0 24px;font-size:16px;line-height:1.5">${e(content.body)}</p>
    ${table}
    <a href="${e(link)}" style="display:inline-block;background:#0d5238;color:#ffffff;text-decoration:none;font-weight:bold;font-size:16px;padding:12px 20px;border-radius:6px">${e(content.button)}</a>
    <p style="margin:24px 0 0;font-size:13px;line-height:1.5;color:#4d6157">${e(content.footer)}</p>
  </div>
</body>
</html>`,
  };
}

export const completeRegistrationMail = (locale: Locale, name: string, link: string) =>
  renderMail(locale, completeRegistration[locale](name), link);

export const accountExistsMail = (locale: Locale, name: string, link: string) =>
  renderMail(locale, accountExists[locale](name), link);

export const resetPasswordMail = (locale: Locale, name: string, link: string) =>
  renderMail(locale, resetPassword[locale](name), link);

export const clubSubmittedMail = (locale: Locale, name: string, club: string, link: string) =>
  renderMail(locale, clubSubmitted[locale](name, club), link);

export const clubDecidedMail = (
  locale: Locale,
  decision: ClubDecision,
  name: string,
  club: string,
  note: string | null,
  link: string,
) => renderMail(locale, clubDecided[locale][decision](name, club, note ?? ''), link);
