import {
  DAY_MINUTES,
  daysBetween,
  matchCapacity,
  MAX_UPCOMING_BOOKINGS,
  organiserShareOf,
  paymentDueAt,
  paymentOptions,
  quoteBooking,
  slotMoments,
  todayIn,
  toLocal,
  toMoment,
  type BookingKind,
  type CalendarEntry,
  type CalendarEntryInput,
  type CalendarResponse,
  type CreateBookingInput,
  type Match,
} from '@bookpadel/shared';
import { and, asc, count, eq, gt, inArray, lt } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import type { Config } from '../../config.ts';
import { isDuplicateKeyError, transactionWithRetry, type Db, type Transaction } from '../../db/client.ts';
import { bookingPlayers, bookings, bookingSlots, clubs, courts, users } from '../../db/schema.ts';
import { AppError, notFound, unauthenticated } from '../../errors.ts';
import type { BackgroundTasks } from '../../lib/background.ts';
import {
  bookingCancelledByClubMail,
  bookingConfirmedMail,
  clubBookingMail,
  matchCancelledMail,
} from '../../lib/booking-emails.ts';
import type { Mailer } from '../../lib/mailer.ts';
import type { UserRow } from '../../plugins/session.ts';
import { loadSchedules } from '../clubs/schedules.ts';
import type { BillingService } from '../invoices/billing.ts';
import { openRoom, type MatchService } from '../matches/service.ts';
import { waitingCounts } from '../waitlist/counts.ts';
import { loadLedgers, outstanding } from '../payments/ledger.ts';
import { holdUntil, type PaymentService } from '../payments/service.ts';
import { fullName } from '../social/players.ts';
import { loadMailData } from './mail-data.ts';
import { bookingTime, isFreeToCancel, type BookingRow } from './time.ts';

type ClubRow = typeof clubs.$inferSelect;

const HOUR_MS = 60 * 60 * 1000;
/** How far from today a club can write in its own calendar. */
const CALENDAR_DAYS = { back: 1, ahead: 366 };

export class BookingService {
  constructor(
    private readonly db: Db,
    private readonly mailer: Mailer,
    private readonly config: Config,
    private readonly background: BackgroundTasks,
    private readonly matches: MatchService,
    private readonly payments: PaymentService,
    private readonly billing: BillingService,
  ) {
    payments.events = {
      onConfirm: (tx, booking) => openRoom(tx, booking.id, booking.organiserId!),
      onConfirmed: (booking) => this.background.run('booking confirmed', () => this.confirmed(booking.id)),
    };
  }

  /** With online payment the court is only kept for a few minutes, until the first payment arrives. */
  async create(player: UserRow, input: CreateBookingInput): Promise<{ booking: Match; checkoutUrl: string | null }> {
    const { courtId, date, start, duration, expectedPrice, inviteFrom, payment, billTo } = input;
    // Someone who starts again does not want the court they were about to pay for.
    await this.payments.abandon(player.id);
    const { id, paymentId } = await transactionWithRetry(this.db, async (tx) => {
      const now = new Date();
      // All locks come first: what is read afterwards is then up to date, and an
      // owner changing prices or closing days waits for us, or we for them.
      const [locked] = await tx.select({ status: users.status }).from(users).where(eq(users.id, player.id)).for('update');
      // Deleted or suspended since the request began.
      if (locked?.status !== 'active') throw unauthenticated();
      const [target] = await tx
        .select({ club: clubs, court: courts })
        .from(courts)
        .innerJoin(clubs, eq(clubs.id, courts.clubId))
        .where(eq(courts.id, courtId))
        .for('share');
      if (!target || !target.court.isActive || target.club.status !== 'approved') throw notFound();
      const { club, court } = target;
      if (await this.payments.overdueBookingId(tx, player.id)) throw new AppError(409, 'payment_overdue');

      const [upcoming] = await tx
        .select({ total: count() })
        .from(bookings)
        .where(and(eq(bookings.organiserId, player.id), inArray(bookings.status, ['pending', 'confirmed']), gt(bookings.endsAt, now)));
      if (upcoming!.total >= MAX_UPCOMING_BOOKINGS) throw new AppError(409, 'booking_limit');

      const daysAhead = daysBetween(todayIn(club.timezone, now), date);
      const slots = slotMoments(date, start, duration, club.timezone);
      const schedule = (await loadSchedules(tx, [club.id])).get(club.id)!;
      const price = quoteBooking(schedule, courtId, date, start, duration);
      const allowed =
        daysAhead >= 0 && daysAhead <= club.bookingWindowDays && club.durations.includes(duration) && slots && slots[0]! > now;
      if (!allowed || price === null) throw new AppError(409, 'slot_unavailable');
      if (price !== expectedPrice) throw new AppError(409, 'price_changed');

      const capacity = matchCapacity(court.type);
      const online = this.payments.takesOnline(club);
      if (!paymentOptions({ price, capacity, online, atClub: club.payAtClub }).includes(payment)) {
        throw new AppError(409, 'payment_unavailable');
      }

      const isOnline = payment !== 'club';
      const buyer = isOnline ? await this.billing.buyer(tx, player, billTo) : null;
      const startsAt = slots[0]!;
      const freeCancelUntil = new Date(startsAt.getTime() - club.cancellationHours * HOUR_MS);
      const bookingId = await this.reserve(tx, slots, {
        clubId: club.id,
        courtId,
        kind: 'player',
        organiserId: player.id,
        price,
        freeCancelUntil,
        inviteFromId: inviteFrom,
        paymentMode: payment,
        ...(isOnline && { status: 'pending' as const, holdUntil: holdUntil(now) }),
        ...(payment === 'split' && { paymentDueAt: paymentDueAt(freeCancelUntil, startsAt, now) }),
      });
      await tx.insert(bookingPlayers).values({ bookingId, userId: player.id, status: 'joined' });
      if (!isOnline) {
        await openRoom(tx, bookingId, player.id);
        return { id: bookingId, paymentId: null };
      }
      const started = await this.payments.begin(tx, {
        bookingId,
        payerId: player.id,
        account: club.paymentAccount!,
        kind: payment === 'split' ? 'share' : 'full',
        amount: payment === 'split' ? organiserShareOf(price, capacity) : price,
        buyer,
      });
      return { id: bookingId, paymentId: started };
    });
    const checkoutUrl = paymentId ? await this.payments.openCheckout(paymentId) : null;
    if (!paymentId) await this.confirmed(id);
    return { booking: await this.matches.get(player.id, id), checkoutUrl };
  }

  /** Once the court is really booked: at once, or when the first payment arrived. */
  private async confirmed(bookingId: string): Promise<void> {
    this.notify(bookingId, 'created');
    const [row] = await this.db
      .select({ booking: bookings, organiser: users })
      .from(bookings)
      .innerJoin(users, eq(users.id, bookings.organiserId))
      .where(eq(bookings.id, bookingId));
    if (!row?.booking.inviteFromId) return;
    // The court is booked either way; a problem with an old friend must not look like a failed booking.
    await this.matches.inviteAgain(row.organiser, bookingId, row.booking.inviteFromId).catch(() => {});
  }

  /** `at`: when they decided it, which for a deleted account can be a little earlier than now. */
  async cancelAsPlayer(player: UserRow, bookingId: string, at = new Date()): Promise<Match> {
    await transactionWithRetry(this.db, async (tx) => {
      const [booking] = await tx
        .select()
        .from(bookings)
        .where(and(eq(bookings.id, bookingId), eq(bookings.organiserId, player.id)))
        .for('update');
      if (!booking || booking.status !== 'confirmed') throw notFound();
      if (booking.startsAt <= at) throw new AppError(409, 'booking_started');
      await this.release(tx, booking.id, 'player', null);
      if (isFreeToCancel(booking, at)) await this.payments.refundAll(tx, booking);
      else await this.payments.collectAfterCancelling(tx, booking);
    });
    this.payments.followUp(bookingId);
    this.notify(bookingId, 'cancelled');
    await this.matches.cancelled(bookingId, player);
    return this.matches.get(player.id, bookingId);
  }

  async calendar(ownerId: string, date: string): Promise<CalendarResponse> {
    const club = await this.ownedClub(this.db, ownerId);
    const dayStart = startOfDay(date, club.timezone);
    const dayEnd = startOfDay(date, club.timezone, 1);
    const organiser = alias(users, 'organiser');
    const rows = await this.db
      .select({ booking: bookings, organiser })
      .from(bookings)
      .leftJoin(organiser, eq(organiser.id, bookings.organiserId))
      .where(
        and(
          eq(bookings.clubId, club.id),
          inArray(bookings.status, ['pending', 'confirmed']),
          lt(bookings.startsAt, dayEnd),
          gt(bookings.endsAt, dayStart),
        ),
      )
      .orderBy(asc(bookings.startsAt));
    const playerRows = await this.db
      .select({ entry: bookingPlayers, user: users })
      .from(bookingPlayers)
      .leftJoin(users, eq(users.id, bookingPlayers.userId))
      .where(
        and(inArray(bookingPlayers.bookingId, [...rows.map((row) => row.booking.id), '']), eq(bookingPlayers.status, 'joined')),
      );
    const playersOf = (booking: BookingRow) =>
      playerRows
        .filter(({ entry }) => entry.bookingId === booking.id && entry.userId !== booking.organiserId)
        .map(({ entry, user }) => (user ? fullName(user) : (entry.guestName ?? '')));
    const ledgers = await loadLedgers(this.db, rows.map((row) => row.booking.id));
    const paymentOf = (booking: BookingRow): CalendarEntry['payment'] => {
      if (booking.kind !== 'player') return null;
      const ledger = ledgers.get(booking.id)!;
      const owed = booking.paymentMode === 'club' ? 0 : outstanding(booking.price, ledger);
      return { mode: booking.paymentMode, state: booking.paymentState, paid: ledger.paid, outstanding: owed };
    };
    const entries = rows.map(({ booking, organiser: player }): CalendarEntry => ({
      ...bookingTime(booking, club.timezone),
      kind: booking.kind,
      courtId: booking.courtId,
      customerName: player ? fullName(player) : booking.customerName,
      customerContact: player ? (player.status === 'deleted' ? null : player.email) : booking.customerPhone,
      note: booking.note,
      players: playersOf(booking),
      payment: paymentOf(booking),
    }));
    return { date, entries, waiting: await waitingCounts(this.db, club, dayStart, dayEnd) };
  }

  /** The club may write outside opening hours and on closed days, but never over another booking. */
  async addEntry(ownerId: string, input: CalendarEntryInput): Promise<void> {
    await transactionWithRetry(this.db, async (tx) => {
      const club = await this.ownedClub(tx, ownerId);
      const [court] = await tx
        .select({ id: courts.id })
        .from(courts)
        .where(and(eq(courts.id, input.courtId), eq(courts.clubId, club.id), eq(courts.archiveKey, '')))
        .for('share');
      if (!court) throw notFound();
      const daysAhead = daysBetween(todayIn(club.timezone), input.date);
      const slots = slotMoments(input.date, input.start, input.duration, club.timezone);
      if (!slots || daysAhead < -CALENDAR_DAYS.back || daysAhead > CALENDAR_DAYS.ahead) {
        throw new AppError(409, 'slot_unavailable');
      }
      await this.reserve(tx, slots, {
        clubId: club.id,
        courtId: court.id,
        kind: input.kind,
        note: input.note,
        ...(input.kind === 'manual' && {
          customerName: input.customerName,
          customerPhone: input.customerPhone,
          price: input.price,
        }),
      });
    });
  }

  async cancelAsClub(ownerId: string, bookingId: string, reason: string | null): Promise<void> {
    const kind = await transactionWithRetry(this.db, async (tx): Promise<BookingKind> => {
      const club = await this.ownedClub(tx, ownerId);
      const [booking] = await tx
        .select()
        .from(bookings)
        .where(and(eq(bookings.id, bookingId), eq(bookings.clubId, club.id)))
        .for('update');
      if (!booking || booking.status !== 'confirmed') throw notFound();
      if (booking.kind === 'player' && booking.endsAt <= new Date()) throw new AppError(409, 'booking_started');
      await this.release(tx, booking.id, 'club', reason);
      if (booking.kind === 'player') await this.payments.refundAll(tx, booking);
      return booking.kind;
    });
    if (kind !== 'player') return;
    this.payments.followUp(bookingId);
    this.notify(bookingId, 'cancelled-by-club');
    await this.matches.cancelled(bookingId, null);
  }

  private async reserve(
    tx: Transaction,
    slots: Date[],
    values: Omit<typeof bookings.$inferInsert, 'startsAt' | 'endsAt'>,
  ): Promise<string> {
    const startsAt = slots[0]!;
    const endsAt = new Date(slots.at(-1)!.getTime() + HOUR_MS / 2);
    const [created] = await tx.insert(bookings).values({ ...values, startsAt, endsAt }).$returningId();
    const bookingId = created!.id;
    try {
      await tx
        .insert(bookingSlots)
        .values(slots.map((slot) => ({ courtId: values.courtId, startsAt: slot, bookingId })));
    } catch (error) {
      if (isDuplicateKeyError(error)) throw new AppError(409, 'slot_taken');
      throw error;
    }
    return bookingId;
  }

  private async release(tx: Transaction, bookingId: string, cancelledBy: 'player' | 'club', reason: string | null) {
    await tx.delete(bookingSlots).where(eq(bookingSlots.bookingId, bookingId));
    await tx
      .update(bookings)
      .set({ status: 'cancelled', cancelledAt: new Date(), cancelledBy, cancelReason: reason })
      .where(eq(bookings.id, bookingId));
  }

  private async ownedClub(db: Db | Transaction, ownerId: string): Promise<ClubRow> {
    const [club] = await db.select().from(clubs).where(eq(clubs.ownerId, ownerId));
    if (!club) throw notFound();
    return club;
  }

  private notify(bookingId: string, event: 'created' | 'cancelled' | 'cancelled-by-club'): void {
    this.background.run(`booking ${event} email`, async () => {
      const data = await loadMailData(this.db, bookingId);
      const [row] = await this.db
        .select({ booking: bookings, owner: users })
        .from(bookings)
        .innerJoin(clubs, eq(clubs.id, bookings.clubId))
        .innerJoin(users, eq(users.id, clubs.ownerId))
        .where(eq(bookings.id, bookingId));
      if (!data || !row) return;
      const { booking, owner } = row;
      if (event !== 'cancelled-by-club') {
        const day = toLocal(booking.startsAt, data.timezone).date;
        const link = `${this.config.APP_URL}/club/calendar?date=${day}`;
        await this.mailer.send({
          to: owner.email,
          ...clubBookingMail(owner.locale, event, owner.firstName, data, link),
        });
      }
      const joined = await this.db
        .select({ user: users })
        .from(bookingPlayers)
        .innerJoin(users, eq(users.id, bookingPlayers.userId))
        .where(and(eq(bookingPlayers.bookingId, bookingId), eq(bookingPlayers.status, 'joined')));
      const make = { created: bookingConfirmedMail, cancelled: matchCancelledMail, 'cancelled-by-club': bookingCancelledByClubMail }[event];
      const link = `${this.config.APP_URL}/bookings/${bookingId}`;
      for (const { user } of joined) {
        // Nobody needs an email about what they just did themselves.
        if (event === 'cancelled' && user.id === booking.organiserId) continue;
        await this.mailer.send({ to: user.email, ...make(user.locale, user.firstName, data, link) });
      }
    });
  }
}

/** Midnight, or the first moment after it if the clocks skip midnight that day. */
function startOfDay(date: string, timezone: string, addDaysCount = 0): Date {
  const midnight = addDaysCount * DAY_MINUTES;
  return toMoment(date, midnight, timezone) ?? toMoment(date, midnight + 60, timezone)!;
}
