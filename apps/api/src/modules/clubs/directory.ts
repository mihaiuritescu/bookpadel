import {
  CLUBS_PER_PAGE,
  DEFAULT_TIMEZONE,
  priceBlocks,
  todayIn,
  type AvailabilityResponse,
  type ClubCard,
  type ClubSearchResponse,
  type clubSearchSchema,
  type PublicClub,
} from '@bookpadel/shared';
import { and, asc, eq, exists, inArray, like, or } from 'drizzle-orm';
import type { z } from 'zod';
import type { Db } from '../../db/client.ts';
import { clubPhotos, clubs, courts, favouriteClubs } from '../../db/schema.ts';
import { notFound } from '../../errors.ts';
import { imageUrl } from '../../lib/images.ts';
import type { UserRow } from '../../plugins/session.ts';
import type { PaymentService } from '../payments/service.ts';
import { loadClubDetails } from './details.ts';
import { freeStartsByCourt, waitableAt } from './free-times.ts';
import { loadSchedules } from './schedules.ts';

type ClubRow = typeof clubs.$inferSelect;

const contains = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

/** What players and visitors can see: approved clubs and their free times. */
export class ClubDirectory {
  constructor(
    private readonly db: Db,
    private readonly payments: PaymentService,
  ) {}

  /** `playerId` marks the player's favourites; the `favourites` filter needs it. */
  async search(input: z.output<typeof clubSearchSchema>, playerId: string | null): Promise<ClubSearchResponse> {
    const date = input.date ?? todayIn(DEFAULT_TIMEZONE);
    const matchingCourts = and(
      eq(courts.isActive, true),
      input.type ? eq(courts.type, input.type) : undefined,
    );
    const rows = await this.db
      .select()
      .from(clubs)
      .where(
        and(
          eq(clubs.status, 'approved'),
          input.county ? eq(clubs.county, input.county) : undefined,
          input.q ? or(like(clubs.name, contains(input.q)), like(clubs.city, contains(input.q))) : undefined,
          exists(this.db.select({ id: courts.id }).from(courts).where(and(eq(courts.clubId, clubs.id), matchingCourts))),
          input.favourites
            ? exists(
                this.db
                  .select({ clubId: favouriteClubs.clubId })
                  .from(favouriteClubs)
                  .where(and(eq(favouriteClubs.userId, playerId ?? ''), eq(favouriteClubs.clubId, clubs.id))),
              )
            : undefined,
        ),
      )
      .orderBy(asc(clubs.name), asc(clubs.id))
      .limit(CLUBS_PER_PAGE + 1)
      .offset((input.page - 1) * CLUBS_PER_PAGE);
    const found = rows.slice(0, CLUBS_PER_PAGE);
    if (found.length === 0) return { date, clubs: [], hasMore: false };

    const ids = found.map((club) => club.id);
    const schedules = await loadSchedules(this.db, ids);
    const courtRows = await this.db.select().from(courts).where(and(inArray(courts.clubId, ids), eq(courts.isActive, true)));
    const photoRows = await this.db
      .select()
      .from(clubPhotos)
      .where(inArray(clubPhotos.clubId, ids))
      .orderBy(asc(clubPhotos.position), asc(clubPhotos.id));
    const wanted = courtRows.filter((court) => !input.type || court.type === input.type);
    const free = await freeStartsByCourt(this.db, found, wanted, schedules, date);
    const favourites = await this.favouritesAmong(playerId, ids);

    const cards = found.map((club): ClubCard => {
      const schedule = schedules.get(club.id)!;
      const clubCourts = courtRows.filter((court) => court.clubId === club.id);
      const searched = wanted.filter((court) => court.clubId === club.id);
      const prices = searched
        .flatMap((court) => priceBlocks(schedule.hours, schedule.priceRules, court.id))
        .flatMap((block) => block.pricePerHour ?? []);
      const cover = photoRows.find((photo) => photo.clubId === club.id);
      const starts = searched.flatMap((court) => free.get(court.id)?.map(({ start }) => start) ?? []);
      return {
        id: club.id,
        name: club.name,
        city: club.city,
        county: club.county,
        coverUrl: cover ? imageUrl('clubs', cover.file) : null,
        courts: {
          single: clubCourts.filter((court) => court.type === 'single').length,
          double: clubCourts.filter((court) => court.type === 'double').length,
        },
        priceFrom: prices.length > 0 ? Math.min(...prices) : null,
        starts: [...new Set(starts)].sort((a, b) => a - b),
        isFavourite: favourites.has(club.id),
      };
    });
    return { date, clubs: cards, hasMore: rows.length > CLUBS_PER_PAGE };
  }

  async get(clubId: string, playerId: string | null): Promise<PublicClub> {
    const club = await this.approvedClub(clubId);
    const favourites = await this.favouritesAmong(playerId, [club.id]);
    const details = await loadClubDetails(this.db, club);
    const { status: _status, statusNote: _note, priceRules: _prices, ...visible } = details;
    return {
      ...visible,
      courts: visible.courts.filter((court) => court.isActive),
      accepts: { online: this.payments.takesOnline(club), atClub: club.payAtClub },
      isFavourite: favourites.has(club.id),
    };
  }

  /** Only approved clubs can be added. Adding or removing twice changes nothing. */
  async setFavourite(player: UserRow, clubId: string, isFavourite: boolean): Promise<void> {
    if (!isFavourite) {
      await this.db
        .delete(favouriteClubs)
        .where(and(eq(favouriteClubs.userId, player.id), eq(favouriteClubs.clubId, clubId)));
      return;
    }
    const club = await this.approvedClub(clubId);
    await this.db.insert(favouriteClubs).ignore().values({ userId: player.id, clubId: club.id });
  }

  private async favouritesAmong(playerId: string | null, clubIds: string[]): Promise<Set<string>> {
    if (!playerId || clubIds.length === 0) return new Set();
    const rows = await this.db
      .select({ clubId: favouriteClubs.clubId })
      .from(favouriteClubs)
      .where(and(eq(favouriteClubs.userId, playerId), inArray(favouriteClubs.clubId, clubIds)));
    return new Set(rows.map((row) => row.clubId));
  }

  async availability(clubId: string, date: string): Promise<AvailabilityResponse> {
    const club = await this.approvedClub(clubId);
    const courtRows = await this.db
      .select()
      .from(courts)
      .where(and(eq(courts.clubId, club.id), eq(courts.isActive, true)))
      .orderBy(asc(courts.createdAt), asc(courts.id));
    const free = await freeStartsByCourt(this.db, [club], courtRows, await loadSchedules(this.db, [club.id]), date);
    const schedule = (await loadSchedules(this.db, [club.id])).get(club.id)!;
    return {
      date,
      courts: courtRows.map((court) => ({ courtId: court.id, starts: free.get(court.id) ?? [] })),
      full: waitableAt(club, courtRows, schedule, free, date),
    };
  }

  private async approvedClub(clubId: string): Promise<ClubRow> {
    const [club] = await this.db.select().from(clubs).where(and(eq(clubs.id, clubId), eq(clubs.status, 'approved')));
    if (!club) throw notFound();
    return club;
  }
}
