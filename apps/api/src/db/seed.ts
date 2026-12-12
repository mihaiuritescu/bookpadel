import type { ClubStatus, CourtInput, OpeningInterval, PreferredSide, PriceRule, UserRole } from '@bookpadel/shared';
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

const demoUsers: DemoUser[] = [
  { email: 'admin@bookpadel.local', firstName: 'Admin', lastName: 'BookPadel', role: 'admin' },
  // No club yet, for trying the setup from the beginning.
  { email: 'club@bookpadel.local', firstName: 'Radu', lastName: 'Marinescu', role: 'club' },
  { email: 'bucuresti@bookpadel.local', firstName: 'Elena', lastName: 'Stan', role: 'club', club: approvedClub },
  { email: 'cluj@bookpadel.local', firstName: 'Mihnea', lastName: 'Rus', role: 'club', club: pendingClub },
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
