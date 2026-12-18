import {
  DAY_MINUTES,
  formatTime,
  toLocal,
  toMoment,
  type Locale,
  type ReceiptDay,
  type ReceiptLine,
  type ReceiptsQuery,
  type ReceiptsResponse,
  type ReceiptTotals,
} from '@bookpadel/shared';
import { and, asc, eq, gte, isNotNull, lt, ne } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { bookings, courts, payments, refunds, users, type clubs } from '../../db/schema.ts';
import { nameIn } from '../../lib/names.ts';
import { fullName } from '../social/players.ts';

type ClubRow = typeof clubs.$inferSelect;

const noTotals = (): ReceiptTotals => ({ paid: 0, paidWithInvoice: 0, refunded: 0, refundedWithInvoice: 0 });

function add(totals: ReceiptTotals, line: ReceiptLine) {
  if (line.kind === 'payment') totals[line.hasInvoiceRequest ? 'paidWithInvoice' : 'paid'] += line.amount;
  else totals[line.hasInvoiceRequest ? 'refundedWithInvoice' : 'refunded'] += line.amount;
}

/**
 * Online payments and refunds by day on the club's clock: payments when the money arrived,
 * refunds on the day they were decided, as the cash register records them. A refund that did not
 * reach the card is left out: the club returns that money another way.
 */
export async function loadReceipts(db: Db, club: ClubRow, { from, to }: ReceiptsQuery): Promise<ReceiptsResponse> {
  const start = toMoment(from, 0, club.timezone)!;
  const end = toMoment(to, DAY_MINUTES, club.timezone)!;
  const columns = { payment: payments, booking: bookings, courtName: courts.name, payer: users };
  const paid = await db
    .select(columns)
    .from(payments)
    .innerJoin(bookings, eq(bookings.id, payments.bookingId))
    .innerJoin(courts, eq(courts.id, bookings.courtId))
    .innerJoin(users, eq(users.id, payments.payerId))
    .where(
      and(
        eq(bookings.clubId, club.id),
        eq(payments.status, 'paid'),
        isNotNull(payments.paidAt),
        gte(payments.paidAt, start),
        lt(payments.paidAt, end),
      ),
    )
    .orderBy(asc(payments.paidAt));
  const returned = await db
    .select({ ...columns, refund: refunds })
    .from(refunds)
    .innerJoin(payments, eq(payments.id, refunds.paymentId))
    .innerJoin(bookings, eq(bookings.id, payments.bookingId))
    .innerJoin(courts, eq(courts.id, bookings.courtId))
    .innerJoin(users, eq(users.id, payments.payerId))
    .where(
      and(eq(bookings.clubId, club.id), ne(refunds.status, 'failed'), gte(refunds.createdAt, start), lt(refunds.createdAt, end)),
    )
    .orderBy(asc(refunds.createdAt));

  const line = (
    kind: ReceiptLine['kind'],
    at: Date,
    amount: number,
    row: (typeof paid)[number],
  ): { date: string; at: Date; line: ReceiptLine } => {
    const local = toLocal(at, club.timezone);
    const game = toLocal(row.booking.startsAt, club.timezone);
    return {
      date: local.date,
      at,
      line: {
        kind,
        time: formatTime(local.minute),
        payerName: fullName(row.payer),
        amount,
        hasInvoiceRequest: row.payment.buyer !== null,
        booking: { date: game.date, start: game.minute, courtName: row.courtName },
        reference: row.payment.intentId,
      },
    };
  };
  const lines = [
    ...paid.map((row) => line('payment', row.payment.paidAt!, row.payment.amount, row)),
    ...returned.map((row) => line('refund', row.refund.createdAt, row.refund.amount, row)),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());

  const days = new Map<string, ReceiptDay>();
  const totals = noTotals();
  for (const item of lines) {
    let day = days.get(item.date);
    if (!day) days.set(item.date, (day = { date: item.date, lines: [], totals: noTotals() }));
    day.lines.push(item.line);
    add(day.totals, item.line);
    add(totals, item.line);
  }
  return { days: [...days.values()], totals };
}

const CSV_TEXT = {
  ro: {
    header: ['Data', 'Ora', 'Tip', 'Jucător', 'Suma (lei)', 'Factură cerută', 'Meciul', 'Terenul', 'Referință Stripe'],
    payment: 'Plată',
    refund: 'Returnare',
    yes: 'da',
    no: 'nu',
  },
  en: {
    header: ['Date', 'Time', 'Type', 'Player', 'Amount (lei)', 'Invoice requested', 'Match', 'Court', 'Stripe reference'],
    payment: 'Payment',
    refund: 'Refund',
    yes: 'yes',
    no: 'no',
  },
} as const;

/**
 * Text that a spreadsheet would run as a formula gets an apostrophe first: names are typed by
 * players. Every cell is quoted, so separators and line breaks inside it stay in it.
 */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

/**
 * For Excel as people in Romania have it: semicolons between cells, a decimal comma in
 * Romanian, and a mark at the start so that it reads the letters with diacritics right.
 * Refunds are negative, so that a column sum is what stayed with the club.
 */
export function receiptsCsv(receipts: ReceiptsResponse, locale: Locale): string {
  const text = CSV_TEXT[locale];
  const money = (bani: number) => {
    const lei = (bani / 100).toFixed(2);
    return locale === 'ro' ? lei.replace('.', ',') : lei;
  };
  const rows = receipts.days.flatMap((day) =>
    day.lines.map((line) =>
      [
        csvCell(day.date),
        csvCell(line.time),
        csvCell(text[line.kind]),
        csvCell(nameIn(locale, line.payerName)),
        money(line.kind === 'refund' ? -line.amount : line.amount),
        csvCell(line.hasInvoiceRequest ? text.yes : text.no),
        csvCell(`${line.booking.date} ${formatTime(line.booking.start)}`),
        csvCell(line.booking.courtName),
        csvCell(line.reference ?? ''),
      ].join(';'),
    ),
  );
  return `﻿${[text.header.map(csvCell).join(';'), ...rows].join('\r\n')}\r\n`;
}
