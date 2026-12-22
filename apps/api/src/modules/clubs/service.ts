import {
  DURATIONS,
  MAX_CLOSURES,
  MAX_COURTS,
  MAX_PHOTOS,
  missingSetup,
  type AdminClubResponse,
  type AdminClubSummary,
  type BookingRulesInput,
  type ClosureInput,
  type ClubDecisionInput,
  type ClubDetails,
  type ClubLocationInput,
  type ClubProfileInput,
  type ClubStatus,
  type CourtInput,
  type OpeningInterval,
  type PriceRule,
} from '@bookpadel/shared';
import { and, count, desc, eq, max, min, sql } from 'drizzle-orm';
import type { Config } from '../../config.ts';
import { isDuplicateKeyError, transactionWithRetry, type Db, type Transaction } from '../../db/client.ts';
import { bookings, closures, clubPhotos, clubs, courts, openingHours, priceRules, users } from '../../db/schema.ts';
import { AppError, notFound } from '../../errors.ts';
import type { BackgroundTasks } from '../../lib/background.ts';
import { clubDecidedMail, clubSubmittedMail } from '../../lib/email-templates.ts';
import type { Mailer } from '../../lib/mailer.ts';
import { loadClubDetails, type ClubRow } from './details.ts';

const DECISION_STATUS = { approve: 'approved', reject: 'rejected', suspend: 'suspended' } as const;

const existingCourts = (clubId: string) => and(eq(courts.clubId, clubId), eq(courts.archiveKey, ''));

/** Which decisions make sense in which state. */
const DECISIONS_FROM: Record<ClubDecisionInput['decision'], readonly ClubStatus[]> = {
  approve: ['pending', 'suspended'],
  reject: ['pending'],
  suspend: ['approved'],
};

export class ClubService {
  constructor(
    private readonly db: Db,
    private readonly mailer: Mailer,
    private readonly config: Config,
    private readonly background: BackgroundTasks,
  ) {}

  async findByOwner(ownerId: string): Promise<ClubDetails | null> {
    const [club] = await this.db.select().from(clubs).where(eq(clubs.ownerId, ownerId));
    return club ? loadClubDetails(this.db, club) : null;
  }

  async create(ownerId: string, profile: ClubProfileInput): Promise<ClubDetails> {
    try {
      await this.db.insert(clubs).values({ ...profile, ownerId, durations: [...DURATIONS] });
    } catch (error) {
      if (isDuplicateKeyError(error)) throw new AppError(409, 'club_exists');
      throw error;
    }
    return (await this.findByOwner(ownerId))!;
  }

  updateProfile(ownerId: string, profile: ClubProfileInput) {
    return this.change(ownerId, async (tx, club) => {
      await tx.update(clubs).set(profile).where(eq(clubs.id, club.id));
    });
  }

  updateLocation(ownerId: string, { location }: ClubLocationInput) {
    return this.change(ownerId, async (tx, club) => {
      await tx.update(clubs).set({ lat: location?.lat ?? null, lng: location?.lng ?? null }).where(eq(clubs.id, club.id));
    });
  }

  updateBookingRules(ownerId: string, { durations, ...rules }: BookingRulesInput) {
    return this.change(ownerId, async (tx, club) => {
      const sorted = [...durations].sort((a, b) => a - b);
      await tx.update(clubs).set({ durations: sorted, ...rules }).where(eq(clubs.id, club.id));
    });
  }

  addCourt(ownerId: string, court: CourtInput) {
    return this.change(ownerId, async (tx, club) => {
      const [existing] = await tx.select({ total: count() }).from(courts).where(existingCourts(club.id));
      if (existing!.total >= MAX_COURTS) throw new AppError(409, 'limit_reached');
      await this.saveCourt(() => tx.insert(courts).values({ ...court, clubId: club.id }));
    });
  }

  updateCourt(ownerId: string, courtId: string, court: CourtInput) {
    return this.change(ownerId, async (tx, club) => {
      const mine = and(eq(courts.id, courtId), existingCourts(club.id));
      const [existing] = await tx.select({ id: courts.id }).from(courts).where(mine);
      if (!existing) throw notFound();
      await this.saveCourt(() => tx.update(courts).set(court).where(mine));
    });
  }

  removeCourt(ownerId: string, courtId: string) {
    return this.change(ownerId, async (tx, club) => {
      const [court] = await tx
        .select({ id: courts.id })
        .from(courts)
        .where(and(eq(courts.id, courtId), existingCourts(club.id)))
        // Waits for bookings being made on this court right now.
        .for('update');
      if (!court) throw notFound();
      const [booked] = await tx
        .select({
          total: count(),
          upcoming: count(sql`case when ${bookings.status} in ('pending', 'confirmed') and ${bookings.endsAt} > ${new Date()} then 1 end`),
        })
        .from(bookings)
        .where(eq(bookings.courtId, court.id));
      if (booked!.upcoming > 0) throw new AppError(409, 'court_has_bookings');
      if (booked!.total === 0) {
        await tx.delete(courts).where(eq(courts.id, court.id));
      } else {
        await tx.delete(priceRules).where(eq(priceRules.courtId, court.id));
        await tx.update(courts).set({ archiveKey: court.id, isActive: false }).where(eq(courts.id, court.id));
      }
    });
  }

  replaceHours(ownerId: string, hours: OpeningInterval[]) {
    return this.change(ownerId, async (tx, club) => {
      await tx.delete(openingHours).where(eq(openingHours.clubId, club.id));
      if (hours.length > 0) {
        await tx
          .insert(openingHours)
          .values(hours.map(({ weekday, start, end }) => ({ clubId: club.id, weekday, start, end })));
      }
    });
  }

  replacePrices(ownerId: string, rules: PriceRule[]) {
    return this.change(ownerId, async (tx, club) => {
      const rows = await tx.select({ id: courts.id }).from(courts).where(existingCourts(club.id));
      const mine = new Set(rows.map((row) => row.id));
      if (rules.some((rule) => rule.courtId !== null && !mine.has(rule.courtId))) throw notFound();
      await tx.delete(priceRules).where(eq(priceRules.clubId, club.id));
      if (rules.length > 0) {
        await tx.insert(priceRules).values(
          rules.map((rule) => ({ ...rule, weekdays: [...rule.weekdays].sort(), clubId: club.id })),
        );
      }
    });
  }

  addClosure(ownerId: string, closure: ClosureInput) {
    return this.change(ownerId, async (tx, club) => {
      const [existing] = await tx.select({ total: count() }).from(closures).where(eq(closures.clubId, club.id));
      if (existing!.total >= MAX_CLOSURES) throw new AppError(409, 'limit_reached');
      await tx.insert(closures).values({ ...closure, clubId: club.id });
    });
  }

  removeClosure(ownerId: string, closureId: string) {
    return this.change(ownerId, async (tx, club) => {
      const [result] = await tx
        .delete(closures)
        .where(and(eq(closures.id, closureId), eq(closures.clubId, club.id)));
      if (result.affectedRows === 0) throw notFound();
    });
  }

  addPhoto(ownerId: string, file: string) {
    return this.change(ownerId, async (tx, club) => {
      const [existing] = await tx
        .select({ total: count(), last: max(clubPhotos.position) })
        .from(clubPhotos)
        .where(eq(clubPhotos.clubId, club.id));
      if (existing!.total >= MAX_PHOTOS) throw new AppError(409, 'limit_reached');
      await tx.insert(clubPhotos).values({ clubId: club.id, file, position: (existing!.last ?? 0) + 1 });
    });
  }

  makeCover(ownerId: string, photoId: string) {
    return this.change(ownerId, async (tx, club) => {
      const photo = await this.findPhoto(tx, club.id, photoId);
      const [existing] = await tx
        .select({ first: min(clubPhotos.position) })
        .from(clubPhotos)
        .where(eq(clubPhotos.clubId, club.id));
      await tx
        .update(clubPhotos)
        .set({ position: (existing!.first ?? 0) - 1 })
        .where(eq(clubPhotos.id, photo.id));
    });
  }

  /** Returns the file name too, so the caller can delete it once the change is saved. */
  async removePhoto(ownerId: string, photoId: string): Promise<{ club: ClubDetails; file: string }> {
    let file = '';
    const club = await this.change(ownerId, async (tx, row) => {
      const photo = await this.findPhoto(tx, row.id, photoId);
      file = photo.file;
      await tx.delete(clubPhotos).where(eq(clubPhotos.id, photo.id));
    });
    return { club, file };
  }

  async submit(ownerId: string): Promise<ClubDetails> {
    const club = await this.change(ownerId, async (tx, row) => {
      if (row.status !== 'draft' && row.status !== 'rejected') throw new AppError(409, 'forbidden');
      if (missingSetup(await loadClubDetails(tx, row)).length > 0) throw new AppError(409, 'club_incomplete');
      await tx
        .update(clubs)
        .set({ status: 'pending', statusNote: null, submittedAt: new Date() })
        .where(eq(clubs.id, row.id));
    });
    this.background.run('club submitted email', async () => {
      const admins = await this.db
        .select()
        .from(users)
        .where(and(eq(users.role, 'admin'), eq(users.status, 'active')));
      const link = `${this.config.APP_URL}/admin/clubs/${club.id}`;
      for (const admin of admins) {
        const mail = clubSubmittedMail(admin.locale, admin.firstName, club.name, link);
        await this.mailer.send({ to: admin.email, ...mail });
      }
    });
    return club;
  }

  async listForAdmin(status?: ClubStatus): Promise<AdminClubSummary[]> {
    const rows = await this.db
      .select()
      .from(clubs)
      .where(status && eq(clubs.status, status))
      .orderBy(desc(clubs.submittedAt), desc(clubs.createdAt))
      .limit(500);
    return rows.map(({ id, name, city, county, status: current, submittedAt }) => ({
      id,
      name,
      city,
      county,
      status: current,
      submittedAt: submittedAt?.toISOString() ?? null,
    }));
  }

  async getForAdmin(clubId: string): Promise<AdminClubResponse> {
    const [row] = await this.db
      .select({ club: clubs, owner: users })
      .from(clubs)
      .innerJoin(users, eq(users.id, clubs.ownerId))
      .where(eq(clubs.id, clubId));
    if (!row) throw notFound();
    const { firstName, lastName, email } = row.owner;
    return { club: await loadClubDetails(this.db, row.club), owner: { firstName, lastName, email } };
  }

  async decide(clubId: string, { decision, note }: ClubDecisionInput): Promise<AdminClubResponse> {
    await this.db.transaction(async (tx) => {
      const [club] = await tx.select().from(clubs).where(eq(clubs.id, clubId)).for('update');
      if (!club) throw notFound();
      if (!DECISIONS_FROM[decision].includes(club.status)) throw new AppError(409, 'forbidden');
      await tx
        .update(clubs)
        .set({ status: DECISION_STATUS[decision], statusNote: decision === 'approve' ? null : note })
        .where(eq(clubs.id, clubId));
    });
    this.background.run('club decision email', async () => {
      const [row] = await this.db
        .select({ club: clubs, owner: users })
        .from(clubs)
        .innerJoin(users, eq(users.id, clubs.ownerId))
        .where(eq(clubs.id, clubId));
      if (!row) return;
      const { owner, club } = row;
      const link = `${this.config.APP_URL}/club`;
      const mail = clubDecidedMail(owner.locale, decision, owner.firstName, club.name, note, link);
      await this.mailer.send({ to: owner.email, ...mail });
    });
    return this.getForAdmin(clubId);
  }

  /** Every change locks the owner's club first, so limits and checks hold with two tabs open. */
  private change(
    ownerId: string,
    apply: (tx: Transaction, club: ClubRow) => Promise<void>,
  ): Promise<ClubDetails> {
    return transactionWithRetry(this.db, async (tx) => {
      const [club] = await tx.select().from(clubs).where(eq(clubs.ownerId, ownerId)).for('update');
      if (!club) throw notFound();
      await apply(tx, club);
      const [updated] = await tx.select().from(clubs).where(eq(clubs.id, club.id));
      return loadClubDetails(tx, updated!);
    });
  }

  private async saveCourt(save: () => Promise<unknown>): Promise<void> {
    try {
      await save();
    } catch (error) {
      if (isDuplicateKeyError(error)) throw new AppError(409, 'court_name_taken');
      throw error;
    }
  }

  private async findPhoto(tx: Transaction, clubId: string, photoId: string) {
    const [photo] = await tx
      .select()
      .from(clubPhotos)
      .where(and(eq(clubPhotos.id, photoId), eq(clubPhotos.clubId, clubId)));
    if (!photo) throw notFound();
    return photo;
  }
}
