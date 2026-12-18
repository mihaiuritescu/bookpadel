import { matchCapacity, type Match, type MatchPlayer } from '@bookpadel/shared';
import { asc, eq, inArray } from 'drizzle-orm';
import type { Db, Transaction } from '../../db/client.ts';
import { bookingPlayers, bookings, clubs, conversations, courts, playerProfiles, users } from '../../db/schema.ts';
import { bookingTime } from '../bookings/time.ts';
import type { PaymentService } from '../payments/service.ts';
import { isChangeWindowOpen, isFull, isResultWindowOpen, loadResults } from '../results/load.ts';
import { toPlayerSummary } from '../social/players.ts';

/** Matches as one person may see them, in the order of the ids. */
export async function loadMatches(
  db: Db | Transaction,
  payments: PaymentService,
  viewerId: string,
  ids: string[],
): Promise<Match[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select({ booking: bookings, club: clubs, court: courts, conversationId: conversations.id })
    .from(bookings)
    .innerJoin(clubs, eq(clubs.id, bookings.clubId))
    .innerJoin(courts, eq(courts.id, bookings.courtId))
    .leftJoin(conversations, eq(conversations.bookingId, bookings.id))
    .where(inArray(bookings.id, ids));
  const playerRows = await db
    .select({ entry: bookingPlayers, user: users, profile: playerProfiles })
    .from(bookingPlayers)
    .leftJoin(users, eq(users.id, bookingPlayers.userId))
    .leftJoin(playerProfiles, eq(playerProfiles.userId, bookingPlayers.userId))
    .where(inArray(bookingPlayers.bookingId, ids))
    .orderBy(asc(bookingPlayers.createdAt), asc(bookingPlayers.id));

  const results = await loadResults(db, viewerId, ids);
  const now = new Date();
  const money = await payments.view(
    viewerId,
    rows.map(({ booking, court }) => ({
      booking,
      capacity: matchCapacity(court.type),
      entries: playerRows.flatMap(({ entry }) => (entry.bookingId === booking.id ? entry : [])),
    })),
  );

  const found = rows.map(({ booking, club, court, conversationId }): Match => {
    const entries = playerRows.filter(({ entry }) => entry.bookingId === booking.id);
    const mine = entries.find(({ entry }) => entry.userId === viewerId)?.entry.status ?? null;
    const isOrganiser = booking.organiserId === viewerId;
    const visible = entries.filter(({ entry }) => {
      if (entry.status === 'joined' || entry.userId === viewerId) return true;
      if (entry.status === 'removed') return false;
      return isOrganiser || (mine === 'joined' && entry.status === 'invited');
    });
    const players = visible.map(({ entry, user, profile }): MatchPlayer => ({
      id: entry.id,
      status: entry.status,
      isOrganiser: entry.userId !== null && entry.userId === booking.organiserId,
      player: user && toPlayerSummary(user, profile),
      guestName: entry.guestName,
      hasPaid: mine === 'joined' && entry.paymentId !== null,
    }));
    const capacity = matchCapacity(court.type);
    const joined = entries.filter(({ entry }) => entry.status === 'joined').length;
    return {
      ...bookingTime(booking, club.timezone),
      club: {
        id: club.id,
        name: club.name,
        address: club.address,
        city: club.city,
        phone: club.phone,
        timezone: club.timezone,
      },
      court: { name: court.name, type: court.type, environment: court.environment },
      freeCancelUntil: (booking.freeCancelUntil ?? booking.startsAt).toISOString(),
      cancelledBy: booking.cancelledBy,
      cancelReason: booking.cancelReason,
      capacity,
      freeSpots: Math.max(0, capacity - joined),
      players: players.sort((a, b) => Number(b.isOrganiser) - Number(a.isOrganiser)),
      visibility: booking.visibility,
      levelMin: booking.levelMin,
      levelMax: booking.levelMax,
      joinMode: booking.joinMode,
      // Who paid how much is nobody else's business; how it will be paid is.
      payment:
        mine === 'joined'
          ? money.get(booking.id)!
          : { ...money.get(booking.id)!, paid: 0, refunded: 0, refundFailed: 0, outstanding: 0, myShare: 0, rest: 0 },
      holdUntil: booking.holdUntil?.toISOString() ?? null,
      isOrganiser,
      myStatus: mine,
      inviteToken: isOrganiser ? booking.inviteToken : null,
      conversationId: mine === 'joined' ? conversationId : null,
      result: mine === 'joined' ? (results.get(booking.id) ?? null) : null,
      canEnterResult:
        mine === 'joined' &&
        booking.kind === 'player' &&
        booking.status === 'confirmed' &&
        isResultWindowOpen(booking.endsAt, now) &&
        isFull(court.type, joined) &&
        (results.get(booking.id)?.status ?? 'rejected') === 'rejected',
      canChangeResult:
        mine === 'joined' &&
        booking.kind === 'player' &&
        booking.status === 'confirmed' &&
        isChangeWindowOpen(booking.endsAt, now) &&
        results.get(booking.id)?.status === 'confirmed' &&
        !results.get(booking.id)?.change,
    };
  });
  return ids.flatMap((id) => found.find((match) => match.id === id) ?? []);
}
