/**
 * Seed script — populates the database with 10 starter stocks across
 * memes, sports, and entertainment so the landing page's "Top stocks
 * right now" rail and ticker marquee have real rows to surface.
 *
 * Run with:
 *
 *   pnpm --filter @stockwars/api tsx scripts/seed-featured-stocks.ts
 *
 * Idempotent: if a ticker already exists we skip it. Each stock is
 * launched by a distinct synthetic founder user (so the per-creator
 * cooldown in `createStock` doesn't apply across the batch).
 *
 * The script writes through the same `createStock` service the API
 * uses, so the resulting rows are indistinguishable from stocks
 * created by real users — same trade audit, same balance debits,
 * same `Holding` row for the founder. That's important: the user
 * asked for "real stocks so we aren't lying", not for fixture rows
 * pretending to be stocks.
 */
import { STARTING_BALANCE_CENTS } from '@stockwars/config';
import { prisma } from '../src/lib/prisma.js';
import { createStock } from '../src/services/stocks.js';

type Seed = {
  ticker: string;
  displayName: string;
  description: string;
  founderUsername: string;
};

const SEEDS: Seed[] = [
  {
    ticker: 'SKIBIDI',
    displayName: 'Skibidi Toilet',
    description: 'The lore is canon. The cinematic universe is undefeated.',
    founderUsername: 'skibidi_pilled',
  },
  {
    ticker: 'RIZZ',
    displayName: 'Rizz',
    description: 'Pure unadulterated charisma. Up only.',
    founderUsername: 'unspoken_rizz',
  },
  {
    ticker: 'GYATT',
    displayName: 'Gyatt',
    description: 'Index of universal involuntary reactions.',
    founderUsername: 'gyatt_holder',
  },
  {
    ticker: 'LEBRON',
    displayName: 'LeBron James',
    description: 'King James equity. Eternal flex on the haters.',
    founderUsername: 'kingfan23',
  },
  {
    ticker: 'KELCE',
    displayName: 'Travis Kelce',
    description: 'Tight end equity. Backed by the cinematic universe.',
    founderUsername: 'chiefshead',
  },
  {
    ticker: 'CAITLIN',
    displayName: 'Caitlin Clark',
    description: 'Logo threes only. Mid-range is for cowards.',
    founderUsername: 'fevermode',
  },
  {
    ticker: 'TIMMY',
    displayName: 'Timothée Chalamet',
    description: 'Generational floppy hair, generational range.',
    founderUsername: 'curls_only',
  },
  {
    ticker: 'TAYLOR',
    displayName: 'Taylor Swift',
    description: 'Eras tour stays sold out. Beat the secondaries.',
    founderUsername: 'swiftie_dao',
  },
  {
    ticker: 'LAMINE',
    displayName: 'Lamine Yamal',
    description: 'Sixteen-year-old wonderkid. Already ribboned.',
    founderUsername: 'lamasia',
  },
  {
    ticker: 'MONDAY',
    displayName: 'Monday',
    description: 'Inevitable. Not great. We track it anyway.',
    founderUsername: 'sunday_fade',
  },
];

async function ensureFounder(username: string): Promise<string> {
  const existing = await prisma.user.findUnique({
    where: { username },
    select: { id: true },
  });
  if (existing) return existing.id;

  // The seed script doesn't go through Clerk — these synthetic
  // founders only exist in Postgres so the stocks they launched
  // have a real `creator` foreign key. They're "claimed" (not
  // guests) so the discovery service treats them as legitimate
  // accounts and surfaces their stocks normally.
  const created = await prisma.user.create({
    data: {
      username,
      // Synthetic clerkId namespaced so it can't collide with a
      // real Clerk-issued one. The auth middleware never resolves
      // a JWT to this user — they exist purely as a creator FK.
      clerkId: `seed:${username}`,
      cashBalance: STARTING_BALANCE_CENTS,
      // Marking them claimed keeps the discovery filter happy and
      // gives the @founder line on the landing card a real handle.
      accountClaimedAt: new Date(),
      referralCode: makeReferralCode(username),
    },
    select: { id: true },
  });
  return created.id;
}

/**
 * Tiny deterministic referral-code helper — the User table has a
 * unique constraint on `referralCode`, so each seed founder needs
 * their own. We hash the username into 8 alphanumeric chars so
 * re-running the seed always produces the same code for the same
 * founder.
 */
function makeReferralCode(username: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let hash = 2166136261;
  for (let i = 0; i < username.length; i++) {
    hash ^= username.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  let n = hash >>> 0;
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += alphabet[n % alphabet.length] ?? 'A';
    n = Math.floor(n / alphabet.length);
  }
  return code;
}

async function main() {
  let created = 0;
  let skipped = 0;
  for (const seed of SEEDS) {
    const exists = await prisma.stock.findUnique({
      where: { ticker: seed.ticker },
      select: { id: true },
    });
    if (exists) {
      console.log(`[skip] ${seed.ticker} already exists`);
      skipped++;
      continue;
    }
    const founderId = await ensureFounder(seed.founderUsername);
    try {
      const result = await createStock({
        userId: founderId,
        ticker: seed.ticker,
        displayName: seed.displayName,
        description: seed.description,
      });
      console.log(`[ok]   ${seed.ticker} → @${seed.founderUsername} (${result.stock.id})`);
      created++;
    } catch (err) {
      console.error(`[fail] ${seed.ticker}:`, err instanceof Error ? err.message : err);
    }
  }
  console.log(`\nDone. Created ${created}, skipped ${skipped}.`);
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
