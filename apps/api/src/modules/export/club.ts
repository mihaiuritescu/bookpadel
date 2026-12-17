import { formatTime } from '@bookpadel/shared';
import { and, asc, eq, ne } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { closures, clubPhotos, clubs, courts } from '../../db/schema.ts';
import { loadClubDetails } from '../clubs/details.ts';

/** The club itself. Its customers' names, bookings and payments are not the owner's personal data. */
export async function exportClub(db: Db, ownerId: string) {
  const [club] = await db.select().from(clubs).where(eq(clubs.ownerId, ownerId));
  if (!club) return { club: null, photos: [] };
  const details = await loadClubDetails(db, club);
  const photoRows = await db
    .select()
    .from(clubPhotos)
    .where(eq(clubPhotos.clubId, club.id))
    .orderBy(asc(clubPhotos.position), asc(clubPhotos.id));
  const photos = photoRows.map(({ file }, index) => ({ name: `photos/${index + 1}.webp`, file }));
  // The screens leave out past closures and deleted courts.
  const closed = await db.select().from(closures).where(eq(closures.clubId, club.id)).orderBy(asc(closures.startDate));
  const deleted = await db
    .select()
    .from(courts)
    .where(and(eq(courts.clubId, club.id), ne(courts.archiveKey, '')))
    .orderBy(asc(courts.createdAt));

  return {
    club: {
      name: details.name,
      status: details.status,
      statusNote: details.statusNote,
      createdAt: club.createdAt,
      submittedAt: club.submittedAt,
      description: details.description,
      county: details.county,
      city: details.city,
      address: details.address,
      phone: details.phone,
      website: details.website,
      timezone: details.timezone,
      amenities: details.amenities,
      settings: {
        durationsMinutes: details.durations,
        cancellationHours: details.cancellationHours,
        bookingWindowDays: details.bookingWindowDays,
        payAtClub: club.payAtClub,
        canTakeCards: club.canCharge,
        stripeAccount: club.paymentAccount,
      },
      courts: [
        ...details.courts.map(({ id, name, type, environment, isActive }) => ({ id, name, type, environment, isActive, isDeleted: false })),
        ...deleted.map(({ id, name, type, environment }) => ({ id, name, type, environment, isActive: false, isDeleted: true })),
      ],
      openingHours: details.hours.map(({ weekday, start, end }) => ({ weekday, from: formatTime(start), until: formatTime(end) })),
      prices: details.priceRules.map(({ courtId, weekdays, start, end, pricePerHour }) => ({
        courtId,
        weekdays,
        from: formatTime(start),
        until: formatTime(end),
        pricePerHourBani: pricePerHour,
      })),
      closures: closed.map(({ startDate, endDate, reason }) => ({ startDate, endDate, reason })),
      photos: photos.map((photo) => photo.name),
    },
    photos,
  };
}
