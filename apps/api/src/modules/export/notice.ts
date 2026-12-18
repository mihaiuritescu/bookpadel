import type { Locale, UserRole } from '@bookpadel/shared';

export const noticeName = (locale: Locale) => (locale === 'ro' ? 'CITESTE-MA.txt' : 'README.txt');

/** What the download holds and what it leaves out. A download must not look like more than it is. */
export function notice(locale: Locale, role: UserRole, contact: string | undefined): string {
  const isRo = locale === 'ro';
  const say = (ro: string, en: string) => (isRo ? ro : en);
  const isPlayer = role === 'player';
  const isClub = role === 'club';

  const lines = [
    say('Datele tale din BookPadel', 'Your data from BookPadel'),
    '',
    say('Fișiere', 'Files'),
    say('- account.json: contul tău.', '- account.json: your account.'),
    ...(isPlayer
      ? [
          say('- matches.json: meciurile tale, invitațiile și cererile încă deschise.', '- matches.json: your matches, and invitations and requests that are still open.'),
          say('- payments.json: plățile tale, sumele returnate, cererile de factură și documentele.', '- payments.json: your payments, refunds, invoice requests and documents.'),
          say('- messages.json: conversațiile pe care le poți citi și mesajele tale din cele pe care le-ai părăsit.', '- messages.json: the conversations you can read, and your own messages from those you left.'),
          say('- social.json: prieteni, cereri, cluburi favorite, orele pe care le aștepți, jucători blocați de tine și sesizările tale.', '- social.json: friends, requests, favourite clubs, times you are waiting for, players you blocked and reports you made.'),
          say('- notifications.json: notificările tale.', '- notifications.json: your notifications.'),
          say('- photo.webp și invoices/: poza ta și facturile în PDF, dacă există.', '- photo.webp and invoices/: your photo and your invoices as PDF, if there are any.'),
        ]
      : []),
    ...(isClub
      ? [say('- club.json și photos/: clubul tău, setările și pozele lui.', '- club.json and photos/: your club, its settings and its photos.')]
      : []),
    '',
    say(
      'Câmpurile care se termină în "At" sunt în UTC. Cele cu "date" și "time" sunt pe ora clubului. Cele care se termină în "Bani" sunt sume în bani: 100 înseamnă 1 leu.',
      'Fields that end in "At" are in UTC. Those named "date" and "time" are on the club’s clock. Those that end in "Bani" are amounts in bani: 100 is 1 leu.',
    ),
    '',
    say('Ce nu este inclus', 'What is not included'),
    say('- parola, sesiunile, linkurile secrete și identificatorii cardurilor salvate.', '- your password, sessions, secret links and the ids of saved cards.'),
    say('- datele păstrate de Stripe și jurnalele tehnice ale serverelor.', '- data that Stripe keeps and the technical logs of the servers.'),
    ...(isPlayer
      ? [
          say('- datele altor persoane, în afară de numele lor și de ce îți arată aplicația în meciuri și conversații.', '- other people’s data, apart from their names and what the app shows you in matches and conversations.'),
          say('- ce nu îți mai arată aplicația, cum ar fi conversațiile refuzate de tine sau cine te-a blocat.', '- what the app no longer shows you, such as conversations you turned down or who blocked you.'),
          say('- sesizările despre tine.', '- reports about you.'),
          say('- rezervările notate de un club fără legătură cu contul tău. Pe acestea le cere de la club.', '- bookings a club wrote down without a link to your account. Ask the club for those.'),
        ]
      : []),
    ...(isClub
      ? [say('- datele clienților clubului. Încasările pentru contabilitate se descarcă din pagina Plăți.', '- the data of the club’s customers. Receipts for accounting can be downloaded from the Payments page.')]
      : []),
    '',
    contact
      ? say(`Pentru ce lipsește sau pentru alte cereri despre datele tale scrie la ${contact}. Fiecare cerere este analizată separat.`, `For what is missing, or other requests about your data, write to ${contact}. Each request is looked at on its own.`)
      : say('Pentru ce lipsește sau pentru alte cereri despre datele tale scrie echipei BookPadel. Fiecare cerere este analizată separat.', 'For what is missing, or other requests about your data, write to the BookPadel team. Each request is looked at on its own.'),
    say(
      'Descărcarea conține și mesaje și nume ale altor persoane. Dacă le publici sau le folosești în alt scop decât cel personal, răspunzi tu pentru asta.',
      'The download also holds messages and names of other people. If you publish them or use them for more than personal purposes, you are responsible for that.',
    ),
    '',
  ];
  // With the mark, Notepad and Excel show the letters of Romanian correctly.
  return `﻿${lines.join('\r\n')}`;
}
