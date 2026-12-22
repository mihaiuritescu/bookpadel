import type { Amenity, ClubStatus, County, Duration, CourtInput, OpeningInterval, PreferredSide, PriceRule, UserRole } from '@bookpadel/shared';
import { WEEKDAYS } from '@bookpadel/shared';
import { and, eq, isNull } from 'drizzle-orm';
import { loadConfig } from '../config.ts';
import { hashPassword } from '../lib/passwords.ts';
import { createDb, type Transaction } from './client.ts';
import { clubs, courts, openingHours, playerProfiles, priceRules, users } from './schema.ts';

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
  { slug: 'brasov', name: 'Padel Brașov Arena', county: 'BV', city: 'Brașov', address: 'Strada Lungă 120', amenities: ['parking', 'cafe', 'shop', 'wifi'], doubles: 2, singles: 1, environment: 'indoor', open: 8, close: 23, prices: [100, 150], durations: [60, 90] },
  { slug: 'timisoara', name: 'Timișoara Padel Club', county: 'TM', city: 'Timișoara', address: 'Bulevardul Take Ionescu 40', amenities: ['parking', 'changing_rooms', 'showers', 'lockers', 'coaching'], doubles: 4, singles: 0, environment: 'covered', open: 8, close: 24, prices: [110, 170], durations: [60, 90, 120] },
  { slug: 'iasi', name: 'Iași Padel Point', county: 'IS', city: 'Iași', address: 'Strada Palat 7', amenities: ['parking', 'racket_rental', 'cafe'], doubles: 2, singles: 1, environment: 'indoor', open: 9, close: 22, prices: [90, 130], durations: [60, 90] },
  { slug: 'constanta', name: 'Marea Neagră Padel', county: 'CT', city: 'Constanța', address: 'Aleea Țărmului 3', amenities: ['parking', 'showers', 'cafe', 'accessible'], doubles: 3, singles: 1, environment: 'outdoor', open: 8, close: 22, prices: [100, 160], durations: [60, 90, 120] },
  { slug: 'sibiu', name: 'Sibiu Padel Center', county: 'SB', city: 'Sibiu', address: 'Calea Dumbrăvii 55', amenities: ['parking', 'changing_rooms', 'wifi'], doubles: 2, singles: 0, environment: 'indoor', open: 9, close: 23, prices: [80, 120], durations: [60, 90] },
  { slug: 'cluj-sud', name: 'Cluj Padel Hub', county: 'CJ', city: 'Cluj-Napoca', address: 'Strada Observatorului 18', amenities: ['parking', 'changing_rooms', 'showers', 'racket_rental', 'shop', 'coaching'], doubles: 5, singles: 2, environment: 'indoor', open: 7, close: 24, prices: [120, 190], durations: [60, 90, 120] },
  { slug: 'ploiesti', name: 'Ploiești Padel Zone', county: 'PH', city: 'Ploiești', address: 'Strada Gh. Doja 90', amenities: ['parking', 'cafe'], doubles: 2, singles: 1, environment: 'covered', open: 10, close: 22, prices: [90, 120], durations: [60, 90] },
  { slug: 'voluntari', name: 'Padel Nord Voluntari', county: 'IF', city: 'Voluntari', address: 'Șoseaua Nordului 210', amenities: ['parking', 'changing_rooms', 'showers', 'lockers', 'cafe', 'coaching', 'accessible'], doubles: 6, singles: 2, environment: 'indoor', open: 7, close: 24, prices: [130, 210], durations: [60, 90, 120] },
  { slug: 'oradea', name: 'Oradea Padel Club', county: 'BH', city: 'Oradea', address: 'Strada Republicii 31', amenities: ['parking', 'racket_rental'], doubles: 2, singles: 0, environment: 'outdoor', open: 9, close: 21, prices: [70, 100], durations: [60, 90] },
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
    // So that online payment can be tried right away, with pretend money.
    if (!config.STRIPE_SECRET_KEY && config.NODE_ENV !== 'production') {
      const [club] = await db
        .select({ id: clubs.id })
        .from(clubs)
        .innerJoin(users, eq(users.id, clubs.ownerId))
        .where(and(eq(users.email, 'bucuresti@bookpadel.local'), isNull(clubs.paymentAccount)));
      if (club) await db.update(clubs).set({ paymentAccount: `sim_${club.id}`, canCharge: true }).where(eq(clubs.id, club.id));
    }
    console.log(
      added > 0
        ? `Added ${added} demo accounts. Password for all of them: ${DEMO_PASSWORD}`
        : 'Demo accounts are already there.',
    );
  } finally {
    await close();
  }
}
