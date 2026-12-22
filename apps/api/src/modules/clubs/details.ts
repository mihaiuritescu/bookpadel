import type { ClubDetails } from '@bookpadel/shared';
import { and, asc, eq, gte } from 'drizzle-orm';
import type { Db, Transaction } from '../../db/client.ts';
import { closures, clubPhotos, courts, openingHours, priceRules, type clubs } from '../../db/schema.ts';
import { imageUrl } from '../../lib/images.ts';

export type ClubRow = typeof clubs.$inferSelect;

/** Yesterday in UTC, which is never later than today anywhere. */
const recently = () => new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

export async function loadClubDetails(db: Db | Transaction, club: ClubRow): Promise<ClubDetails> {
  // One after another: inside a transaction they share a single connection.
  const photoRows = await db
    .select()
    .from(clubPhotos)
    .where(eq(clubPhotos.clubId, club.id))
    .orderBy(asc(clubPhotos.position), asc(clubPhotos.id));
  const courtRows = await db
    .select()
    .from(courts)
    .where(and(eq(courts.clubId, club.id), eq(courts.archiveKey, '')))
    .orderBy(asc(courts.createdAt), asc(courts.id));
  const hourRows = await db
    .select()
    .from(openingHours)
    .where(eq(openingHours.clubId, club.id))
    .orderBy(asc(openingHours.weekday), asc(openingHours.start));
  const ruleRows = await db.select().from(priceRules).where(eq(priceRules.clubId, club.id)).orderBy(asc(priceRules.id));
  const closureRows = await db
    .select()
    .from(closures)
    .where(and(eq(closures.clubId, club.id), gte(closures.endDate, recently())))
    .orderBy(asc(closures.startDate), asc(closures.endDate));

  return {
    id: club.id,
    status: club.status,
    statusNote: club.statusNote,
    name: club.name,
    description: club.description,
    county: club.county,
    city: club.city,
    address: club.address,
    location: club.lat !== null && club.lng !== null ? { lat: club.lat, lng: club.lng } : null,
    phone: club.phone,
    website: club.website,
    amenities: club.amenities,
    durations: club.durations,
    cancellationHours: club.cancellationHours,
    bookingWindowDays: club.bookingWindowDays,
    timezone: club.timezone,
    photos: photoRows.map(({ id, file }) => ({ id, url: imageUrl('clubs', file) })),
    courts: courtRows.map(({ id, name, type, environment, isActive }) => ({ id, name, type, environment, isActive })),
    hours: hourRows.map(({ weekday, start, end }) => ({ weekday, start, end })),
    priceRules: ruleRows.map(({ courtId, weekdays, start, end, pricePerHour }) => ({
      courtId,
      weekdays,
      start,
      end,
      pricePerHour,
    })),
    closures: closureRows.map(({ id, startDate, endDate, reason }) => ({ id, startDate, endDate, reason })),
  };
}
