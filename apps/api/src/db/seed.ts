import type { NotificationData, SetScore, Amenity, ClubStatus, County, Duration, CourtInput, OpeningInterval, PreferredSide, PriceRule, UserRole } from '@bookpadel/shared';
import { WEEKDAYS } from '@bookpadel/shared';
import { and, asc, eq, isNull, like } from 'drizzle-orm';
import { loadConfig } from '../config.ts';
import { hashPassword } from '../lib/passwords.ts';
import { createDb, type Transaction } from './client.ts';
import {
  bookingPlayers,
  bookingSlots,
  bookings,
  clubs,
  conversationMembers,
  conversations,
  courts,
  friendships,
  matchResultPlayers,
  matchResults,
  messages,
  notifications,
  openingHours,
  playerProfiles,
  priceRules,
  users,
} from './schema.ts';

const DEMO_PASSWORD = 'padel-demo-2026';

interface DemoClub {
  details: Omit<typeof clubs.$inferInsert, 'ownerId' | 'status'> & { status: ClubStatus };
  courts: CourtInput[];
  hours: OpeningInterval[];
  /** `court` is the name of the court the price belongs to. */
  prices: (Omit<PriceRule, 'courtId'> & { court?: string })[];
}

interface DemoUser {
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  level?: number;
  side?: PreferredSide;
  club?: DemoClub;
}

const h = (hours: number) => hours * 60;
const lei = (amount: number) => amount * 100;
const workdays = [1, 2, 3, 4, 5];
const weekend = [6, 7];
const court = (name: string, details: Partial<CourtInput> = {}): CourtInput => ({
  name,
  type: 'double',
  environment: 'indoor',
  isActive: true,
  ...details,
});

const approvedClub: DemoClub = {
  details: {
    status: 'approved',
    submittedAt: new Date(),
    name: 'Padel Demo București',
    description: 'Club demonstrativ cu terenuri acoperite, deschis până la miezul nopții.',
    county: 'B',
    city: 'București',
    address: 'Strada Exemplului 10, Sector 1',
    lat: 44.4396,
    lng: 26.0963,
    phone: '0700 000 001',
    amenities: ['parking', 'changing_rooms', 'showers', 'racket_rental', 'cafe'],
    durations: [60, 90, 120],
    cancellationHours: 24,
  },
  courts: [court('Terenul 1'), court('Terenul 2'), court('Terenul 3', { type: 'single' })],
  hours: WEEKDAYS.map((weekday) => ({ weekday, start: h(8), end: h(24) })),
  prices: [
    { weekdays: workdays, start: h(8), end: h(16), pricePerHour: lei(120) },
    { weekdays: workdays, start: h(16), end: h(24), pricePerHour: lei(180) },
    { weekdays: weekend, start: h(8), end: h(24), pricePerHour: lei(160) },
    { court: 'Terenul 3', weekdays: [...WEEKDAYS], start: h(8), end: h(24), pricePerHour: lei(90) },
  ],
};

const pendingClub: DemoClub = {
  details: {
    status: 'pending',
    submittedAt: new Date(),
    name: 'Padel Demo Cluj',
    description: 'Club demonstrativ în aer liber, cu pauză la prânz în timpul săptămânii.',
    county: 'CJ',
    city: 'Cluj-Napoca',
    address: 'Strada Exemplului 25',
    lat: 46.7712,
    lng: 23.6236,
    phone: '0700 000 002',
    amenities: ['parking', 'coaching'],
    durations: [90, 120],
    cancellationHours: 12,
  },
  courts: [court('Central', { environment: 'outdoor' }), court('Panoramic', { environment: 'covered' })],
  hours: [
    ...workdays.flatMap((weekday) => [
      { weekday, start: h(9), end: h(13) },
      { weekday, start: h(15), end: h(22) },
    ]),
    ...weekend.map((weekday) => ({ weekday, start: h(9), end: h(22) })),
  ],
  prices: [{ weekdays: [...WEEKDAYS], start: h(9), end: h(22), pricePerHour: lei(140) }],
};

/** More approved clubs, so that the search and the home page can be seen with a fuller list. */
interface Spec {
  slug: string;
  name: string;
  county: County;
  city: string;
  address: string;
  lat: number;
  lng: number;
  amenities: Amenity[];
  doubles: number;
  singles: number;
  environment: CourtInput['environment'];
  open: number;
  close: number;
  /** Lei per hour: before 16:00 on workdays, and the rest. */
  prices: [number, number];
  durations: Duration[];
}

const specs: Spec[] = [
  { slug: 'brasov', lat: 45.6427, lng: 25.5887, name: 'Padel Brașov Arena', county: 'BV', city: 'Brașov', address: 'Strada Lungă 120', amenities: ['parking', 'cafe', 'shop', 'wifi'], doubles: 2, singles: 1, environment: 'indoor', open: 8, close: 23, prices: [100, 150], durations: [60, 90] },
  { slug: 'timisoara', lat: 45.7489, lng: 21.2087, name: 'Timișoara Padel Club', county: 'TM', city: 'Timișoara', address: 'Bulevardul Take Ionescu 40', amenities: ['parking', 'changing_rooms', 'showers', 'lockers', 'coaching'], doubles: 4, singles: 0, environment: 'covered', open: 8, close: 24, prices: [110, 170], durations: [60, 90, 120] },
  { slug: 'iasi', lat: 47.1585, lng: 27.6014, name: 'Iași Padel Point', county: 'IS', city: 'Iași', address: 'Strada Palat 7', amenities: ['parking', 'racket_rental', 'cafe'], doubles: 2, singles: 1, environment: 'indoor', open: 9, close: 22, prices: [90, 130], durations: [60, 90] },
  { slug: 'constanta', lat: 44.1733, lng: 28.6383, name: 'Marea Neagră Padel', county: 'CT', city: 'Constanța', address: 'Aleea Țărmului 3', amenities: ['parking', 'showers', 'cafe', 'accessible'], doubles: 3, singles: 1, environment: 'outdoor', open: 8, close: 22, prices: [100, 160], durations: [60, 90, 120] },
  { slug: 'sibiu', lat: 45.7983, lng: 24.1256, name: 'Sibiu Padel Center', county: 'SB', city: 'Sibiu', address: 'Calea Dumbrăvii 55', amenities: ['parking', 'changing_rooms', 'wifi'], doubles: 2, singles: 0, environment: 'indoor', open: 9, close: 23, prices: [80, 120], durations: [60, 90] },
  { slug: 'cluj-sud', lat: 46.752, lng: 23.57, name: 'Cluj Padel Hub', county: 'CJ', city: 'Cluj-Napoca', address: 'Strada Observatorului 18', amenities: ['parking', 'changing_rooms', 'showers', 'racket_rental', 'shop', 'coaching'], doubles: 5, singles: 2, environment: 'indoor', open: 7, close: 24, prices: [120, 190], durations: [60, 90, 120] },
  { slug: 'ploiesti', lat: 44.9365, lng: 26.03, name: 'Ploiești Padel Zone', county: 'PH', city: 'Ploiești', address: 'Strada Gh. Doja 90', amenities: ['parking', 'cafe'], doubles: 2, singles: 1, environment: 'covered', open: 10, close: 22, prices: [90, 120], durations: [60, 90] },
  { slug: 'voluntari', lat: 44.49, lng: 26.17, name: 'Padel Nord Voluntari', county: 'IF', city: 'Voluntari', address: 'Șoseaua Nordului 210', amenities: ['parking', 'changing_rooms', 'showers', 'lockers', 'cafe', 'coaching', 'accessible'], doubles: 6, singles: 2, environment: 'indoor', open: 7, close: 24, prices: [130, 210], durations: [60, 90, 120] },
  { slug: 'oradea', lat: 47.0465, lng: 21.9189, name: 'Oradea Padel Club', county: 'BH', city: 'Oradea', address: 'Strada Republicii 31', amenities: ['parking', 'racket_rental'], doubles: 2, singles: 0, environment: 'outdoor', open: 9, close: 21, prices: [70, 100], durations: [60, 90] },
];

const moreClubs: { slug: string; club: DemoClub }[] = specs.map((spec) => ({
  slug: spec.slug,
  club: {
    details: {
      status: 'approved',
      submittedAt: new Date(),
      name: spec.name,
      description: `Club demonstrativ din ${spec.city}, pentru a vedea o listă mai plină.`,
      county: spec.county,
      city: spec.city,
      address: spec.address,
      lat: spec.lat,
      lng: spec.lng,
      phone: '0700 000 100',
      amenities: spec.amenities,
      durations: spec.durations,
      cancellationHours: 12,
    },
    courts: [
      ...Array.from({ length: spec.doubles }, (_, i) => court(`Terenul ${i + 1}`, { environment: spec.environment })),
      ...Array.from({ length: spec.singles }, (_, i) => court(`Simplu ${i + 1}`, { type: 'single', environment: spec.environment })),
    ],
    hours: WEEKDAYS.map((weekday) => ({ weekday, start: h(spec.open), end: h(spec.close) })),
    prices: [
      { weekdays: workdays, start: h(spec.open), end: h(16), pricePerHour: lei(spec.prices[0]) },
      { weekdays: workdays, start: h(16), end: h(spec.close), pricePerHour: lei(spec.prices[1]) },
      { weekdays: weekend, start: h(spec.open), end: h(spec.close), pricePerHour: lei(spec.prices[1]) },
    ],
  },
}));

const demoUsers: DemoUser[] = [
  { email: 'admin@bookpadel.local', firstName: 'Admin', lastName: 'BookPadel', role: 'admin' },
  // No club yet, for trying the setup from the beginning.
  { email: 'club@bookpadel.local', firstName: 'Radu', lastName: 'Marinescu', role: 'club' },
  { email: 'bucuresti@bookpadel.local', firstName: 'Elena', lastName: 'Stan', role: 'club', club: approvedClub },
  { email: 'cluj@bookpadel.local', firstName: 'Mihnea', lastName: 'Rus', role: 'club', club: pendingClub },
  ...moreClubs.map(({ slug, club }): DemoUser => ({ email: `${slug}@bookpadel.local`, firstName: 'Club', lastName: club.details.city, role: 'club', club })),
  // Opponents for the competitive matches that give Ana and Ștefan a level trend.
  { email: 'mara@bookpadel.local', firstName: 'Mara', lastName: 'Dinu', role: 'player', level: 3.5, side: 'right' },
  { email: 'calin@bookpadel.local', firstName: 'Călin', lastName: 'Moraru', role: 'player', level: 3.5, side: 'left' },
  { email: 'ana@bookpadel.local', firstName: 'Ana', lastName: 'Ionescu', role: 'player', level: 3.5, side: 'left' },
  { email: 'stefan@bookpadel.local', firstName: 'Ștefan', lastName: 'Popa', role: 'player', level: 4, side: 'right' },
  { email: 'ioana@bookpadel.local', firstName: 'Ioana', lastName: 'Țurcanu', role: 'player', level: 2.5, side: 'both' },
  { email: 'vlad@bookpadel.local', firstName: 'Vlad', lastName: 'Dumitru', role: 'player', level: 5, side: 'left' },
];

async function addClub(tx: Transaction, ownerId: string, club: DemoClub) {
  const [created] = await tx.insert(clubs).values({ ...club.details, ownerId }).$returningId();
  const clubId = created!.id;
  const courtIds = new Map<string, string>();
  for (const [index, details] of club.courts.entries()) {
    // Spaced out, because courts are listed in the order they were added.
    const createdAt = new Date(Date.now() + index);
    const [row] = await tx.insert(courts).values({ ...details, clubId, createdAt }).$returningId();
    courtIds.set(details.name, row!.id);
  }
  await tx.insert(openingHours).values(club.hours.map((interval) => ({ ...interval, clubId })));
  await tx.insert(priceRules).values(
    club.prices.map(({ court: name, ...rule }) => ({ ...rule, clubId, courtId: name ? courtIds.get(name)! : null })),
  );
}

/** Marks the matches added here, so they are added only once. */
const MATCH_NOTE = 'demo match';

/** Midnight UTC of the day `days` from now, moved to `hour` local time in Romania. */
function romanianTime(days: number, hour: number): Date {
  const day = new Date(Date.now() + days * 86_400_000);
  const guess = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hour));
  const shown = Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Bucharest', hour: '2-digit', hourCycle: 'h23' }).format(guess),
  );
  return new Date(guess.getTime() - (shown - hour) * 3_600_000);
}

const matchPlan = [
  { organiser: 'stefan', others: ['vlad'], day: 1, hour: 19, level: [3.5, 5], mode: 'instant' },
  { organiser: 'ioana', others: [], day: 2, hour: 18, level: [2, 3.5], mode: 'instant' },
  { organiser: 'vlad', others: ['stefan', 'ioana'], day: 2, hour: 20, level: [3.5, 5.5], mode: 'request' },
  { organiser: 'stefan', others: [], day: 3, hour: 18, level: [3, 4.5], mode: 'instant' },
  { organiser: 'ioana', others: ['vlad'], day: 4, hour: 19, level: [2.5, 4], mode: 'instant' },
  { organiser: 'vlad', others: [], day: 5, hour: 18, level: [4, 6], mode: 'request' },
] as const;

/** Open matches with free places, so that the match list and the home page are not empty. */
async function addMatches(db: ReturnType<typeof createDb>['db']): Promise<number> {
  const people = new Map<string, string>();
  for (const name of ['stefan', 'ioana', 'vlad']) {
    const [row] = await db.select({ id: users.id }).from(users).where(eq(users.email, `${name}@bookpadel.local`));
    if (row) people.set(name, row.id);
  }
  if (people.size < 3) return 0;
  let added = 0;
  for (const [index, { slug, club }] of moreClubs.entries()) {
    const [row] = await db
      .select({ id: clubs.id })
      .from(clubs)
      .innerJoin(users, eq(users.id, clubs.ownerId))
      .where(eq(users.email, `${slug}@bookpadel.local`));
    if (!row) continue;
    const [done] = await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(eq(bookings.clubId, row.id), like(bookings.note, `${MATCH_NOTE}%`)))
      .limit(1);
    if (done) continue;
    const doubles = await db
      .select({ id: courts.id })
      .from(courts)
      .where(and(eq(courts.clubId, row.id), eq(courts.type, 'double')))
      .orderBy(asc(courts.createdAt));
    if (doubles.length === 0) continue;
    const evening = club.prices[1]!.pricePerHour;
    // Two or three matches per club, from different days.
    for (let k = 0; k < 2 + (index % 2); k++) {
      const plan = matchPlan[(index + k * 2) % matchPlan.length]!;
      // A different day for each, so that two never share a court and a time.
      const court = doubles[k % doubles.length]!;
      const startsAt = romanianTime(plan.day + k * 2, plan.hour);
      const endsAt = new Date(startsAt.getTime() + 60 * 60_000);
      const organiserId = people.get(plan.organiser)!;
      await db.transaction(async (tx) => {
        const [booking] = await tx
          .insert(bookings)
          .values({
            clubId: row.id,
            courtId: court.id,
            kind: 'player',
            status: 'confirmed',
            startsAt,
            endsAt,
            price: evening,
            organiserId,
            note: MATCH_NOTE,
            freeCancelUntil: new Date(startsAt.getTime() - 24 * 3_600_000),
            paymentMode: 'club',
            visibility: 'open',
            joinMode: plan.mode,
            levelMin: plan.level[0],
            levelMax: plan.level[1],
          })
          .$returningId();
        const bookingId = booking!.id;
        await tx.insert(bookingSlots).values(
          [0, 1].map((slot) => ({ courtId: court.id, startsAt: new Date(startsAt.getTime() + slot * 30 * 60_000), bookingId })),
        );
        const joined = [plan.organiser, ...plan.others] as string[];
        await tx.insert(bookingPlayers).values(joined.map((name) => ({ bookingId, userId: people.get(name)!, status: 'joined' as const })));
      });
      added++;
    }
  }
  return added;
}

/** Marks the played matches added here, so they are added only once. */
const PLAYED_NOTE = 'demo played';
const pairOf = (a: string, b: string) => [a, b].sort().join(':');
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000);

const playedPlan = [
  // Teams are [a, b]. Friendly on purpose: a competitive result would move the demo players' levels.
  { daysAgo: 3, hour: 19, a: ['ana', 'stefan'], b: ['ioana', 'vlad'], format: 'best_of_3', sets: [{ a: 6, b: 3 }, { a: 6, b: 4 }], winner: 'a' },
  { daysAgo: 7, hour: 18, a: ['ana', 'vlad'], b: ['stefan', 'ioana'], format: 'best_of_3', sets: [{ a: 4, b: 6 }, { a: 6, b: 3 }, { a: 7, b: 10, superTieBreak: true }], winner: 'b' },
  { daysAgo: 11, hour: 20, a: ['ana', 'ioana'], b: ['stefan', 'vlad'], format: 'one_set', sets: [{ a: 6, b: 4 }], winner: 'a' },
] as const;

const COMPETITIVE_NOTE = 'demo competitive';

const competitivePlan = [
  // Counted for real: the results wait to be worked into levels, which the server does within seconds.
  { daysAgo: 34, hour: 18, a: ['ana', 'stefan'], b: ['mara', 'calin'], sets: [{ a: 6, b: 4 }, { a: 6, b: 3 }], winner: 'a' },
  { daysAgo: 28, hour: 19, a: ['ana', 'calin'], b: ['stefan', 'mara'], sets: [{ a: 6, b: 2 }, { a: 6, b: 4 }], winner: 'a' },
  { daysAgo: 22, hour: 18, a: ['ana', 'mara'], b: ['stefan', 'calin'], sets: [{ a: 3, b: 6 }, { a: 4, b: 6 }], winner: 'b' },
  { daysAgo: 16, hour: 20, a: ['ana', 'stefan'], b: ['mara', 'calin'], sets: [{ a: 7, b: 5 }, { a: 6, b: 4 }], winner: 'a' },
  { daysAgo: 10, hour: 19, a: ['ana', 'calin'], b: ['stefan', 'mara'], sets: [{ a: 4, b: 6 }, { a: 6, b: 3 }, { a: 7, b: 10, superTieBreak: true }], winner: 'b' },
  { daysAgo: 4, hour: 18, a: ['ana', 'mara'], b: ['stefan', 'calin'], sets: [{ a: 6, b: 3 }, { a: 6, b: 4 }], winner: 'a' },
] as const;

/** Competitive results for Ana, Ștefan and two new players, so that levels move and the profile has a trend. */
async function addCompetitive(db: ReturnType<typeof createDb>['db']): Promise<boolean> {
  const people = new Map<string, string>();
  for (const name of ['ana', 'stefan', 'mara', 'calin']) {
    const [row] = await db.select({ id: users.id }).from(users).where(eq(users.email, `${name}@bookpadel.local`));
    if (!row) return false;
    people.set(name, row.id);
  }
  const [done] = await db.select({ id: bookings.id }).from(bookings).where(eq(bookings.note, COMPETITIVE_NOTE)).limit(1);
  if (done) return false;
  const [club] = await db
    .select({ id: clubs.id })
    .from(clubs)
    .innerJoin(users, eq(users.id, clubs.ownerId))
    .where(eq(users.email, 'brasov@bookpadel.local'));
  if (!club) return false;
  const [court] = await db
    .select({ id: courts.id })
    .from(courts)
    .where(and(eq(courts.clubId, club.id), eq(courts.type, 'double')))
    .orderBy(asc(courts.createdAt))
    .limit(1);
  if (!court) return false;

  await db.transaction(async (tx) => {
    for (const plan of competitivePlan) {
      const startsAt = romanianTime(-plan.daysAgo, plan.hour);
      const endsAt = new Date(startsAt.getTime() + 90 * 60_000);
      const [booking] = await tx
        .insert(bookings)
        .values({
          clubId: club.id,
          courtId: court.id,
          kind: 'player',
          status: 'confirmed',
          startsAt,
          endsAt,
          price: 16_000,
          organiserId: people.get(plan.a[0])!,
          note: COMPETITIVE_NOTE,
          freeCancelUntil: new Date(startsAt.getTime() - 24 * 3_600_000),
          paymentMode: 'club',
        })
        .$returningId();
      const bookingId = booking!.id;
      await tx.insert(bookingSlots).values(
        [0, 1, 2].map((slot) => ({ courtId: court.id, startsAt: new Date(startsAt.getTime() + slot * 30 * 60_000), bookingId })),
      );
      const teams = [...plan.a.map((name) => ({ name, team: 'a' as const })), ...plan.b.map((name) => ({ name, team: 'b' as const }))];
      const entries = new Map<string, string>();
      for (const { name } of teams) {
        const [entry] = await tx.insert(bookingPlayers).values({ bookingId, userId: people.get(name)!, status: 'joined' }).$returningId();
        entries.set(name, entry!.id);
      }
      const [result] = await tx
        .insert(matchResults)
        .values({
          bookingId,
          status: 'confirmed',
          format: 'best_of_3',
          sets: plan.sets as unknown as SetScore[],
          winner: plan.winner,
          setsA: plan.sets.filter((set) => set.a > set.b).length,
          setsB: plan.sets.filter((set) => set.b > set.a).length,
          isCompetitive: true,
          ratingPending: true,
          submittedBy: people.get(plan.a[0])!,
          submittedAt: endsAt,
          decidedBy: people.get(plan.b[0])!,
          decidedAt: new Date(endsAt.getTime() + 3_600_000),
          confirmsAt: new Date(endsAt.getTime() + 24 * 3_600_000),
        })
        .$returningId();
      await tx
        .insert(matchResultPlayers)
        .values(teams.map(({ name, team }) => ({ resultId: result!.id, entryId: entries.get(name)!, userId: people.get(name)!, team })));
    }
  });
  return true;
}

/**
 * What the social screens show for Ana: friends, a chat, played matches with confirmed results and
 * notifications. Nothing for Ioana or Vlad to find unread, and no tie between Ana and either of them,
 * because the browser tests make those themselves.
 */
async function addSocial(db: ReturnType<typeof createDb>['db']): Promise<boolean> {
  const people = new Map<string, string>();
  for (const name of ['ana', 'stefan', 'ioana', 'vlad']) {
    const [row] = await db.select({ id: users.id }).from(users).where(eq(users.email, `${name}@bookpadel.local`));
    if (row) people.set(name, row.id);
  }
  if (people.size < 4) return false;
  const [ana, stefan, ioana] = [people.get('ana')!, people.get('stefan')!, people.get('ioana')!];
  const [done] = await db.select({ key: friendships.pairKey }).from(friendships).where(eq(friendships.pairKey, pairOf(ana, stefan)));
  if (done) return false;
  const [club] = await db
    .select({ id: clubs.id })
    .from(clubs)
    .innerJoin(users, eq(users.id, clubs.ownerId))
    .where(eq(users.email, 'brasov@bookpadel.local'));
  if (!club) return false;
  const [court] = await db
    .select({ id: courts.id })
    .from(courts)
    .where(and(eq(courts.clubId, club.id), eq(courts.type, 'double')))
    .orderBy(asc(courts.createdAt))
    .limit(1);
  if (!court) return false;

  await db.transaction(async (tx) => {
    await tx.insert(friendships).values([
      { pairKey: pairOf(ana, stefan), requesterId: ana, addresseeId: stefan, acceptedAt: ago(48) },
      { pairKey: pairOf(stefan, ioana), requesterId: ioana, addresseeId: stefan, acceptedAt: ago(96) },
      // Waiting for Ana to answer.
      { pairKey: pairOf(ana, ioana), requesterId: ioana, addresseeId: ana },
    ]);

    const played: { id: string; actor: string }[] = [];
    for (const plan of playedPlan) {
      const startsAt = romanianTime(-plan.daysAgo, plan.hour);
      const endsAt = new Date(startsAt.getTime() + 90 * 60_000);
      const [booking] = await tx
        .insert(bookings)
        .values({
          clubId: club.id,
          courtId: court.id,
          kind: 'player',
          status: 'confirmed',
          startsAt,
          endsAt,
          price: 16_000,
          organiserId: people.get(plan.a[0])!,
          note: PLAYED_NOTE,
          freeCancelUntil: new Date(startsAt.getTime() - 24 * 3_600_000),
          paymentMode: 'club',
        })
        .$returningId();
      const bookingId = booking!.id;
      await tx.insert(bookingSlots).values(
        [0, 1, 2].map((slot) => ({ courtId: court.id, startsAt: new Date(startsAt.getTime() + slot * 30 * 60_000), bookingId })),
      );
      const teams = [...plan.a.map((name) => ({ name, team: 'a' as const })), ...plan.b.map((name) => ({ name, team: 'b' as const }))];
      const entries = new Map<string, string>();
      for (const { name } of teams) {
        const [entry] = await tx
          .insert(bookingPlayers)
          .values({ bookingId, userId: people.get(name)!, status: 'joined' })
          .$returningId();
        entries.set(name, entry!.id);
      }
      const decided = new Date(endsAt.getTime() + 3_600_000);
      const [result] = await tx
        .insert(matchResults)
        .values({
          bookingId,
          status: 'confirmed',
          format: plan.format,
          sets: plan.sets as unknown as SetScore[],
          winner: plan.winner,
          setsA: plan.sets.filter((set) => set.a > set.b).length,
          setsB: plan.sets.filter((set) => set.b > set.a).length,
          isCompetitive: false,
          submittedBy: people.get(plan.a[0])!,
          submittedAt: endsAt,
          decidedBy: people.get(plan.b[0])!,
          decidedAt: decided,
          confirmsAt: new Date(endsAt.getTime() + 24 * 3_600_000),
        })
        .$returningId();
      await tx
        .insert(matchResultPlayers)
        .values(teams.map(({ name, team }) => ({ resultId: result!.id, entryId: entries.get(name)!, userId: people.get(name)!, team })));
      played.push({ id: bookingId, actor: plan.a[0] });
    }

    // A chat with Stefan; his last message is not read yet.
    const [chat] = await tx
      .insert(conversations)
      .values({ type: 'direct', pairKey: pairOf(ana, stefan), status: 'open', lastMessageAt: ago(2) })
      .$returningId();
    const talk = [
      [stefan, 'Salut! Jucăm joi seara?', 30],
      [ana, 'Da, sunt liberă după 19. Rezervi tu terenul?', 29],
      [stefan, 'Fac asta acum. Ioana și Vlad vin și ei.', 28],
      [ana, 'Perfect, ne vedem acolo 🎾', 27],
      [stefan, 'Am adus și mingile noi. Ești gata de revanșă?', 2],
    ] as const;
    let lastRead = '';
    let lastId = '';
    for (const [sender, body, hours] of talk) {
      const [message] = await tx
        .insert(messages)
        .values({ conversationId: chat!.id, senderId: sender, body, createdAt: ago(hours) })
        .$returningId();
      lastId = message!.id;
      if (sender === ana || hours > 3) lastRead = lastId;
    }
    await tx.insert(conversationMembers).values([
      { conversationId: chat!.id, userId: stefan, lastReadId: lastId },
      // Ana has read everything but the last message.
      { conversationId: chat!.id, userId: ana, lastReadId: lastRead },
    ]);

    const matchData = async (id: string): Promise<NotificationData['match']> => {
      const [row] = await tx.select({ startsAt: bookings.startsAt }).from(bookings).where(eq(bookings.id, id));
      const local = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bucharest', dateStyle: 'short', timeStyle: 'short' }).format(row!.startsAt);
      const [date, time] = local.split(' ') as [string, string];
      const [hours, minutes] = time.split(':').map(Number) as [number, number];
      return { id, clubName: 'Padel Brașov Arena', date, start: hours * 60 + minutes };
    };
    const name = (key: string) => ({ id: people.get(key)!, name: key === 'ana' ? 'Ana Ionescu' : key === 'stefan' ? 'Ștefan Popa' : key === 'ioana' ? 'Ioana Țurcanu' : 'Vlad Dumitru' });
    await tx.insert(notifications).values([
      { userId: ana, type: 'friend_request', data: { actor: name('ioana') }, createdAt: ago(5) },
      { userId: ana, type: 'result_confirmed', data: { actor: name('stefan'), match: await matchData(played[0]!.id) }, createdAt: ago(20) },
      { userId: ana, type: 'friend_accepted', data: { actor: name('stefan') }, readAt: ago(40), createdAt: ago(48) },
      { userId: ana, type: 'result_confirmed', data: { actor: name('vlad'), match: await matchData(played[1]!.id) }, readAt: ago(150), createdAt: ago(160) },
    ]);
  });
  return true;
}

/** Marks the desk entries added here, so they are added only once. */
const DESK_NOTE = 'demo desk';

/** Bookings written by the club itself, so that its calendar has more than players' matches in it. */
async function addDesk(db: ReturnType<typeof createDb>['db']): Promise<boolean> {
  const [club] = await db
    .select({ id: clubs.id })
    .from(clubs)
    .innerJoin(users, eq(users.id, clubs.ownerId))
    .where(eq(users.email, 'brasov@bookpadel.local'));
  if (!club) return false;
  const [done] = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.clubId, club.id), like(bookings.note, `${DESK_NOTE}%`)))
    .limit(1);
  if (done) return false;
  const club_courts = await db.select({ id: courts.id }).from(courts).where(eq(courts.clubId, club.id)).orderBy(asc(courts.createdAt));
  if (club_courts.length < 2) return false;
  const plan = [
    { court: 0, day: 0, hour: 11, minutes: 90, kind: 'manual', name: 'Radu Marin', phone: '0722 111 222', price: 12_000, note: `${DESK_NOTE}: phone booking` },
    { court: 1, day: 0, hour: 16, minutes: 60, kind: 'manual', name: 'Echipa Delta', phone: '0733 444 555', price: 8_000, note: `${DESK_NOTE}: company evening` },
    { court: 1, day: 1, hour: 10, minutes: 120, kind: 'block', name: null, phone: null, price: null, note: `${DESK_NOTE}: new lines painted` },
    { court: 0, day: 2, hour: 17, minutes: 90, kind: 'manual', name: 'Mara Pop', phone: '0744 777 888', price: 12_000, note: `${DESK_NOTE}: regular` },
    { court: 1, day: 4, hour: 12, minutes: 60, kind: 'manual', name: 'Cătălin Rus', phone: null, price: 8_000, note: `${DESK_NOTE}: lesson` },
  ] as const;
  for (const entry of plan) {
    const court = club_courts[entry.court]!;
    const startsAt = romanianTime(entry.day, entry.hour);
    const endsAt = new Date(startsAt.getTime() + entry.minutes * 60_000);
    await db.transaction(async (tx) => {
      const [booking] = await tx
        .insert(bookings)
        .values({
          clubId: club.id,
          courtId: court.id,
          kind: entry.kind,
          status: 'confirmed',
          startsAt,
          endsAt,
          price: entry.price,
          customerName: entry.name,
          customerPhone: entry.phone,
          note: entry.note,
          paymentMode: 'club',
        })
        .$returningId();
      const slots = entry.minutes / 30;
      await tx.insert(bookingSlots).values(
        Array.from({ length: slots }, (_, slot) => ({ courtId: court.id, startsAt: new Date(startsAt.getTime() + slot * 30 * 60_000), bookingId: booking!.id })),
      );
    });
  }
  return true;
}

const config = loadConfig();
if (!config.SEED_DEMO) {
  console.log('Demo data is turned off.');
} else {
  const { db, close } = createDb(config.DATABASE_URL);
  try {
    const passwordHash = await hashPassword(DEMO_PASSWORD);
    let added = 0;
    for (const { level, side, club, ...user } of demoUsers) {
      const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, user.email));
      if (existing) continue;
      added++;
      await db.transaction(async (tx) => {
        const [created] = await tx.insert(users).values({ ...user, passwordHash, locale: 'ro' }).$returningId();
        const userId = created!.id;
        if (user.role === 'player') await tx.insert(playerProfiles).values({ userId, level, preferredSide: side });
        if (club) await addClub(tx, userId, club);
      });
    }
    // Demo clubs made before the map existed get their pin.
    for (const { email, club } of demoUsers) {
      const { lat, lng } = club?.details ?? {};
      if (lat == null || lng == null) continue;
      const [owner] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
      if (owner) await db.update(clubs).set({ lat, lng }).where(and(eq(clubs.ownerId, owner.id), isNull(clubs.lat)));
    }
    // So that online payment can be tried right away, with pretend money.
    if (!config.STRIPE_SECRET_KEY && config.NODE_ENV !== 'production') {
      const [club] = await db
        .select({ id: clubs.id })
        .from(clubs)
        .innerJoin(users, eq(users.id, clubs.ownerId))
        .where(and(eq(users.email, 'bucuresti@bookpadel.local'), isNull(clubs.paymentAccount)));
      if (club) await db.update(clubs).set({ paymentAccount: `sim_${club.id}`, canCharge: true }).where(eq(clubs.id, club.id));
    }
    const matches = await addMatches(db);
    if (await addDesk(db)) console.log('Added desk bookings and a block for the Brașov club.');
    if (await addSocial(db)) console.log('Added friends, a chat, played matches and notifications for Ana.');
    if (await addCompetitive(db)) console.log('Added competitive matches for Ana and Ștefan, to be worked into levels.');
    if (matches > 0) console.log(`Added ${matches} open matches.`);
    console.log(
      added > 0
        ? `Added ${added} demo accounts. Password for all of them: ${DEMO_PASSWORD}`
        : 'Demo accounts are already there.',
    );
  } finally {
    await close();
  }
}
