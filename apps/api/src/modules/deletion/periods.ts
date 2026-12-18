import { DEFAULT_TIMEZONE, toLocal, toMoment } from '@bookpadel/shared';

/*
 * How long is kept what is left of deleted accounts. The dialog and the last email say the same,
 * so a change here changes both texts.
 */

/** For claims: Codul civil, art. 2517. */
export const IDENTITY_YEARS = 3;
/** Legea contabilității 82/1991, art. 25, for the club whose document it is. */
export const DOCUMENT_YEARS = 5;
/** Also for the first message of someone who was turned down: long enough to report it. */
export const HIDDEN_MESSAGE_DAYS = 30;
export const REPORT_MONTHS = 6;
/** That an account was deleted, without who it was. */
export const PROOF_YEARS = 3;
/** Who deleted their account while suspended cannot come straight back. */
export const BARRED_YEARS = 3;

/** An account nobody used for this long is deleted, GDPR article 5(1)(e): kept no longer than needed. */
export const UNUSED_YEARS = 3;
/** From the warning email to the deletion. */
export const WARNING_DAYS = 30;
/** How exact "last used" is kept. Fewer writes, and less to know about when someone was online. */
export const ACTIVITY_GRAIN_DAYS = 1;

const DAY_MS = 24 * 60 * 60 * 1000;

export const daysBefore = (now: Date, days: number) => new Date(now.getTime() - days * DAY_MS);

export function monthsBefore(now: Date, months: number): Date {
  const then = new Date(now);
  then.setUTCMonth(then.getUTCMonth() - months);
  return then;
}

export const yearsBefore = (now: Date, years: number) => monthsBefore(now, years * 12);

export function yearsAfter(from: Date, years: number): Date {
  return monthsBefore(from, -years * 12);
}

/**
 * Until when documents of that moment are kept: five years from 1 July of the year after it. A
 * payment at any time in 2026 is kept until 1 July 2032.
 */
export function documentsKeptUntil(at: Date): Date {
  const year = Number(toLocal(at, DEFAULT_TIMEZONE).date.slice(0, 4));
  return toMoment(`${year + 1 + DOCUMENT_YEARS}-07-01`, 0, DEFAULT_TIMEZONE)!;
}
