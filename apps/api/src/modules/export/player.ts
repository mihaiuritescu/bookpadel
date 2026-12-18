import { formatTime, toLocal, type Locale, type Match } from '@bookpadel/shared';
import { asc, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import {
  billingDetails,
  bookings,
  clubs,
  courts,
  favouriteClubs,
  waitlistEntries,
  invoiceDocuments,
  notifications,
  payments,
  playerProfiles,
  refunds,
  reports,
} from '../../db/schema.ts';
import { nameIn } from '../../lib/names.ts';
import { groupBy } from '../../lib/group-by.ts';
import { bookingTime } from '../bookings/time.ts';
import type { ChatService } from '../chat/service.ts';
import type { MatchService } from '../matches/service.ts';
import type { SocialService } from '../social/service.ts';
import { fullName } from '../social/players.ts';

/*
 * A player's data. What is about other people comes from the functions behind the screens, so
 * that the download never shows more than they do: that is also what keeps blocks silent.
 * Every field is listed by hand, so that a new column is not exported by accident.
 */

export async function exportProfile(db: Db, userId: string) {
  const [profile] = await db.select().from(playerProfiles).where(eq(playerProfiles.userId, userId));
  const [billing] = await db.select().from(billingDetails).where(eq(billingDetails.userId, userId));
  return {
    profile: {
      level: profile?.level ?? null,
      declaredLevel: profile?.startLevel ?? null,
      levelReliability: profile?.levelReliability ?? 0,
      preferredSide: profile?.preferredSide ?? null,
      isSearchable: profile?.isSearchable ?? true,
    },
    billing: { person: billing?.person ?? null, company: billing?.company ?? null },
  };
}

export async function exportMatches(db: Db, matches: MatchService, userId: string, locale: Locale) {
  const booked = await db
    .select({ id: bookings.id, createdAt: bookings.createdAt })
    .from(bookings)
    .where(eq(bookings.organiserId, userId));
  const bookedAt = new Map(booked.map((row) => [row.id, row.createdAt]));
  return (await matches.listAll(userId)).map((match: Match) => ({
    id: match.id,
    status: match.status,
    myStatus: match.myStatus,
    isOrganiser: match.isOrganiser,
    bookedAt: bookedAt.get(match.id) ?? null,
    startsAt: match.startsAt,
    date: match.date,
    time: formatTime(match.start),
    durationMinutes: match.duration,
    club: { name: match.club.name, address: match.club.address, city: match.club.city, phone: match.club.phone },
    court: match.court,
    priceBani: match.price,
    paymentMode: match.payment.mode,
    freeCancelUntilAt: match.freeCancelUntil,
    cancelledBy: match.cancelledBy,
    cancelReason: match.cancelReason,
    settings: {
      visibility: match.visibility,
      joinMode: match.joinMode,
      levelMin: match.levelMin,
      levelMax: match.levelMax,
    },
    players: match.players.map(({ player, guestName, status, isOrganiser }) => ({
      name: nameIn(locale, player ? fullName(player) : guestName),
      isGuest: !player,
      status,
      isOrganiser,
    })),
    result: match.result && {
      status: match.result.status,
      format: match.result.format,
      sets: match.result.sets,
      winner: match.result.winner,
      isCompetitive: match.result.isCompetitive,
      enteredByMe: match.result.submittedBy === userId,
      enteredAt: match.result.submittedAt,
      teamA: match.result.teamA.map(({ player, guestName }) => nameIn(locale, player ? fullName(player) : guestName)),
      teamB: match.result.teamB.map(({ player, guestName }) => nameIn(locale, player ? fullName(player) : guestName)),
    },
  }));
}

export async function exportPayments(db: Db, userId: string) {
  const mine = eq(payments.payerId, userId);
  const rows = await db
    .select({ payment: payments, booking: bookings, club: clubs, courtName: courts.name })
    .from(payments)
    .innerJoin(bookings, eq(bookings.id, payments.bookingId))
    .innerJoin(clubs, eq(clubs.id, bookings.clubId))
    .innerJoin(courts, eq(courts.id, bookings.courtId))
    .where(mine)
    .orderBy(asc(payments.id));
  const returned = await db
    .select({ refund: refunds })
    .from(refunds)
    .innerJoin(payments, eq(payments.id, refunds.paymentId))
    .where(mine)
    .orderBy(asc(refunds.id));
  const issued = await db
    .select({ document: invoiceDocuments })
    .from(invoiceDocuments)
    .innerJoin(payments, eq(payments.id, invoiceDocuments.paymentId))
    .where(mine)
    .orderBy(asc(invoiceDocuments.createdAt));

  const refundsOf = groupBy(returned, ({ refund }) => refund.paymentId);
  const documentsOf = groupBy(issued, ({ document }) => document.paymentId);
  const pdfs: { name: string; file: string }[] = [];

  const list = rows.map(({ payment, booking, club, courtName }) => {
    const { date, start } = bookingTime(booking, club.timezone);
    return {
      id: payment.id,
      bookingId: booking.id,
      booking: { clubName: club.name, courtName, date, time: formatTime(start) },
      kind: payment.kind,
      status: payment.status,
      amountBani: payment.amount,
      createdAt: payment.createdAt,
      paidAt: payment.paidAt,
      description: payment.description,
      stripeReference: payment.intentId,
      invoiceRequest: payment.buyer,
      invoiceRequestSentToClub: payment.invoiceToldBuyer,
      refunds: (refundsOf.get(payment.id) ?? []).map(({ refund }) => ({
        amountBani: refund.amount,
        status: refund.status,
        createdAt: refund.createdAt,
        byClub: refund.byClub,
        isLatePayment: refund.isLate,
      })),
      documents: (documentsOf.get(payment.id) ?? []).map(({ document }) => {
        const name = document.file && `invoices/${document.kind}-${document.subjectId}.pdf`;
        if (name) pdfs.push({ name, file: document.file! });
        return {
          kind: document.kind,
          number: document.number,
          amountBani: document.amount,
          createdAt: document.createdAt,
          file: name,
        };
      }),
    };
  });
  return { list, pdfs };
}

export async function exportMessages(chat: ChatService, userId: string, locale: Locale) {
  const { current, left } = await chat.readableBy(userId);
  return {
    conversations: current.map(({ conversation, messages }) => ({
      type: conversation.type,
      with: conversation.other && nameIn(locale, fullName(conversation.other)),
      match: conversation.match && {
        id: conversation.match.id,
        clubName: conversation.match.clubName,
        date: conversation.match.date,
        time: formatTime(conversation.match.start),
      },
      // One that was turned down still says "sent", as on the screen.
      request: conversation.request,
      messages: messages.map(({ sender, event, body, isDeleted, createdAt }) => ({
        from: sender && nameIn(locale, fullName(sender)),
        isMine: !event && sender?.id === userId,
        event,
        text: body,
        isDeleted,
        createdAt,
      })),
    })),
    myMessagesInChatsILeft: left.map(({ match, body, createdAt }) => ({
      match: { id: match.id, clubName: match.clubName, date: match.date, time: formatTime(match.start) },
      text: body,
      createdAt,
    })),
  };
}

export async function exportSocial(db: Db, social: SocialService, userId: string) {
  const { friends, received, sent, blocked } = await social.friends(userId);
  const favourites = await db
    .select({ name: clubs.name, city: clubs.city, createdAt: favouriteClubs.createdAt })
    .from(favouriteClubs)
    .innerJoin(clubs, eq(clubs.id, favouriteClubs.clubId))
    .where(eq(favouriteClubs.userId, userId))
    .orderBy(asc(favouriteClubs.createdAt));
  // Without the name: a report can be about any id, so it would tell the name behind each one.
  const waiting = await db
    .select({ club: clubs, startsAt: waitlistEntries.startsAt, duration: waitlistEntries.duration, notifiedAt: waitlistEntries.notifiedAt, createdAt: waitlistEntries.createdAt })
    .from(waitlistEntries)
    .innerJoin(clubs, eq(clubs.id, waitlistEntries.clubId))
    .where(eq(waitlistEntries.userId, userId))
    .orderBy(asc(waitlistEntries.startsAt));
  const reported = await db
    .select({ reason: reports.reason, details: reports.details, createdAt: reports.createdAt })
    .from(reports)
    .where(eq(reports.reporterId, userId))
    .orderBy(asc(reports.id));
  return {
    friends: friends.map(fullName),
    friendRequestsReceived: received.map(fullName),
    friendRequestsSent: sent.map(fullName),
    blockedByMe: blocked.map(fullName),
    favouriteClubs: favourites,
    waitingFor: waiting.map(({ club, startsAt, duration, notifiedAt, createdAt }) => {
      const { date, minute } = toLocal(startsAt, club.timezone);
      return { clubName: club.name, date, time: formatTime(minute), durationMinutes: duration, toldAt: notifiedAt, createdAt };
    }),
    reportsIMade: reported,
  };
}

export async function exportNotifications(db: Db, userId: string, locale: Locale) {
  const rows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(asc(notifications.id));
  return rows.map(({ type, data: { actor, match, amount }, createdAt, readAt }) => ({
    type,
    from: actor ? nameIn(locale, actor.name) : null,
    match: match ? { id: match.id, clubName: match.clubName, date: match.date, time: formatTime(match.start) } : null,
    amountBani: amount ?? null,
    createdAt,
    readAt,
  }));
}
