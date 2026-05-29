/**
 * Second-pass seed for $CASOA: bumps the viewer + like denorms to look
 * like a viral hit, and backfills the trade history with ~90 synthetic
 * trades spread across the past 36 hours so the candle chart looks
 * full instead of "30 trades inside one minute."
 *
 *   - viewerCount → 31,500
 *   - likeCount   → 2,300
 *   - ~85 backdated trades (mix of BUYs and SELLs) interleaved over
 *     the past 36 hours, attributed to the existing bot users. Their
 *     cumulative cashIn/sharesOut nets to (0, 0) so the real trade
 *     history that follows them lands on the same final stock state.
 *
 * The candle chart endpoint (`/api/stocks/:id/price-history?range=all`)
 * replays every Trade row chronologically and computes OHLC from the
 * cumulative AMM curve state — so as long as each row's totalCents +
 * shares are self-consistent (we use sharesForCash / cashForShares to
 * derive them), the chart's prices match the curve and the candles
 * look real.
 *
 * Run after seed-casoa-activity.ts:
 *   pnpm --filter @stockwars/api tsx scripts/seed-casoa-chart.ts
 *
 * Idempotent: a Transaction-less marker (one Trade with feeCents = 7n)
 * is used to detect a prior run and bail out.
 */
import {
  TOTAL_SUPPLY,
  VIRTUAL_RESERVE_CENTS,
  cashForShares,
  sharesForCash,
} from '@stockwars/config';
import { prisma } from '../src/lib/prisma.js';

const TICKER = 'CASOA';
const TARGET_VIEWS = 31_500;
const TARGET_LIKES = 2_300;

// Sentinel feeCents value used to mark synthetic chart-fill trades —
// real trades only ever produce feeCents in cents-rounded values
// (0% on the creator buy-in, 3% on others), never 7n. Cheap re-run guard.
const CHART_FILL_FEE_MARKER = 7n;

// Spread synthetic trades across the past 36 hours; leave a 10-minute
// quiet gap before "now" so they don't overlap with the existing real
// trade burst from seed-casoa-activity.ts.
const WINDOW_END_OFFSET_MS = 10 * 60 * 1000; // 10 min ago
const WINDOW_START_OFFSET_MS = 36 * 60 * 60 * 1000; // 36 h ago

type SyntheticTrade = {
  type: 'BUY' | 'SELL';
  totalCents: bigint;
  shares: bigint;
  pricePerShareCents: bigint;
  createdAt: Date;
  bot: string;
};

/**
 * Deterministic pseudo-random so re-running this on dev produces the
 * same chart shape (easier to eyeball regressions).
 */
function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Build a chronological sequence of (BUY, SELL) trades that nets back
 * to (0, 0) cumulative cashIn/sharesOut. The shape is a slow pump from
 * $0 to a peak of ~$3500 across the first ~28 hours, then an unwind
 * back to $0 across the final ~8 hours, with small contra-trades
 * injected throughout to keep the candles varied (not monotonic).
 */
function generateTrades(botUsernames: string[]): SyntheticTrade[] {
  const rng = mulberry32(42);
  const pickBot = (): string => {
    const idx = Math.floor(rng() * botUsernames.length);
    return botUsernames[idx] ?? botUsernames[0] ?? '';
  };

  const trades: SyntheticTrade[] = [];
  let cumCash = 0n;
  let cumShares = 0n;
  const now = Date.now();
  const startMs = now - WINDOW_START_OFFSET_MS;
  const endMs = now - WINDOW_END_OFFSET_MS;

  const pushBuy = (cents: bigint, atMs: number) => {
    if (cents <= 0n) return;
    const shares = sharesForCash(cumCash, cumShares, cents);
    if (shares <= 0n) return;
    const pricePerShareCents = (cents + shares - 1n) / shares;
    cumCash += cents;
    cumShares += shares;
    trades.push({
      type: 'BUY',
      totalCents: cents,
      shares,
      pricePerShareCents,
      createdAt: new Date(atMs),
      bot: pickBot(),
    });
  };

  const pushSell = (shares: bigint, atMs: number) => {
    if (shares <= 0n || shares > cumShares) return;
    const cents = cashForShares(cumCash, cumShares, shares);
    if (cents <= 0n) return;
    const pricePerShareCents = (cents + shares - 1n) / shares;
    cumCash -= cents;
    cumShares -= shares;
    trades.push({
      type: 'SELL',
      totalCents: cents,
      shares,
      pricePerShareCents,
      createdAt: new Date(atMs),
      bot: pickBot(),
    });
  };

  // --- Phase 1: pump from $0 to ~$3500 across the first 28h ---
  // 55 buys with sizes that decrease as the curve steepens, plus 8
  // contra-sells sprinkled in for "profit takers" so the candles
  // include red bars not just green ones.
  const phase1EndMs = startMs + 28 * 60 * 60 * 1000;
  const phase1Steps = 55;
  const phase1Span = phase1EndMs - startMs;
  // Hand-tuned buy ladder — starts small, peaks mid-phase, tapers off.
  // Sum is ~$3500 in cents.
  const phase1Buys = [
    25, 40, 55, 80, 35, 120, 60, 90, 110, 150, 75, 95, 130, 70, 180, 45, 100, 65, 140, 85, 200, 50,
    110, 165, 90, 75, 220, 60, 95, 140, 55, 170, 80, 105, 65, 130, 45, 90, 120, 70, 85, 55, 100, 35,
    75, 60, 90, 45, 70, 30, 55, 80, 40, 65, 25,
  ];

  // Step indices where we inject a small contra-sell (in shares-of-recent-buy).
  const phase1ContraSellSteps = new Set([7, 14, 21, 27, 33, 39, 46, 51]);
  let lastBuyShares = 0n;
  for (let i = 0; i < phase1Steps; i += 1) {
    const cents = BigInt(phase1Buys[i] ?? 50) * 100n;
    const atMs = startMs + Math.floor((i + rng() * 0.6) * (phase1Span / phase1Steps));
    const prevShares = cumShares;
    pushBuy(cents, atMs);
    lastBuyShares = cumShares - prevShares;
    if (phase1ContraSellSteps.has(i) && lastBuyShares > 0n) {
      // Sell back ~25-45% of the most recent buy a few minutes later.
      const fraction = 25n + BigInt(Math.floor(rng() * 20));
      const sellShares = (lastBuyShares * fraction) / 100n;
      const sellAtMs = atMs + Math.floor((2 + rng() * 8) * 60 * 1000); // 2-10 min later
      pushSell(sellShares, sellAtMs);
    }
  }

  // --- Phase 2: unwind cumulative state back to (0, 0) across 8h ---
  // The final entry is forced to liquidate every remaining share.
  const phase2StartMs = phase1EndMs + 30 * 60 * 1000; // 30 min "consolidation" gap
  const phase2EndMs = endMs;
  const phase2Span = phase2EndMs - phase2StartMs;
  const phase2Steps = 28;
  // Inject 4 small contra-BUYs into the unwind so the dump has wicks.
  const phase2ContraBuySteps = new Set([4, 10, 17, 23]);

  for (let i = 0; i < phase2Steps; i += 1) {
    const remaining = phase2Steps - i;
    // Sell roughly cumShares / remaining each step, jittered ±20%.
    const baseShares = cumShares / BigInt(remaining);
    const jitter = 80n + BigInt(Math.floor(rng() * 40));
    let sellShares = (baseShares * jitter) / 100n;
    if (i === phase2Steps - 1) sellShares = cumShares; // final liquidation
    if (sellShares > cumShares) sellShares = cumShares;
    const atMs = phase2StartMs + Math.floor((i + rng() * 0.6) * (phase2Span / phase2Steps));
    pushSell(sellShares, atMs);

    if (phase2ContraBuySteps.has(i) && cumCash > 0n) {
      // Small buy 3-12 min later — recovery wick on the way down.
      const cents = BigInt(20 + Math.floor(rng() * 40)) * 100n;
      const buyAtMs = atMs + Math.floor((3 + rng() * 9) * 60 * 1000);
      pushBuy(cents, buyAtMs);
    }
  }

  // Safety net: if rounding has left any residual shares or cash,
  // emit one tiny corrective sell so we land exactly at (0, 0).
  if (cumShares > 0n) {
    pushSell(cumShares, endMs - 60 * 1000);
  }

  // Sort by createdAt so the price-history replay sees them in order
  // (the inserts above are already roughly chronological but the
  // contra-trades come slightly after their parent buy).
  trades.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  return trades;
}

async function main() {
  const stock = await prisma.stock.findUnique({
    where: { ticker: TICKER },
    select: { id: true, cashIn: true, sharesOut: true, likeCount: true, viewerCount: true },
  });
  if (!stock) {
    console.error(`[fail] $${TICKER} not found.`);
    process.exit(1);
  }

  // --- Bump viewer + like denorms ---
  const newLikes = Math.max(TARGET_LIKES, stock.likeCount);
  const newViews = Math.max(TARGET_VIEWS, stock.viewerCount);
  await prisma.stock.update({
    where: { id: stock.id },
    data: { likeCount: newLikes, viewerCount: newViews },
  });
  console.log(
    `[ok]   viewerCount → ${newViews.toLocaleString()}, likeCount → ${newLikes.toLocaleString()}`,
  );

  // --- Idempotency check: skip if we already filled the chart ---
  const priorFill = await prisma.trade.findFirst({
    where: { stockId: stock.id, feeCents: CHART_FILL_FEE_MARKER },
    select: { id: true },
  });
  if (priorFill) {
    console.log('[skip] chart-fill trades already present. Done.');
    return;
  }

  // --- Resolve bot users to attribute synthetic trades to ---
  const bots = await prisma.user.findMany({
    where: { isBot: true },
    select: { id: true, username: true },
    take: 30,
  });
  if (bots.length === 0) {
    console.error('[fail] no bot users found — run seed-casoa-activity.ts first.');
    process.exit(1);
  }
  const byUsername = new Map(bots.map((b) => [b.username, b.id] as const));
  const usernames = bots.map((b) => b.username);

  // --- Generate the synthetic trade list ---
  const trades = generateTrades(usernames);
  console.log(`[ok]   generated ${trades.length} synthetic trades.`);

  // --- Bulk insert as Trade rows ---
  // createMany is the cheapest path; we never need the inserted ids.
  // The feeCents marker survives so re-runs short-circuit cleanly.
  const data = trades
    .filter((t) => byUsername.has(t.bot))
    .map((t) => ({
      // biome-ignore lint/style/noNonNullAssertion: t.bot is guaranteed present by the .filter(byUsername.has) above
      userId: byUsername.get(t.bot)!,
      stockId: stock.id,
      type: t.type,
      shares: t.shares,
      pricePerShareCents: t.pricePerShareCents,
      totalCents: t.totalCents,
      feeCents: CHART_FILL_FEE_MARKER,
      createdAt: t.createdAt,
    }));

  const inserted = await prisma.trade.createMany({ data });
  console.log(`[ok]   inserted ${inserted.count} Trade rows.`);

  // --- Verify cumulative state lands at (0, 0) ---
  let cumCash = 0n;
  let cumShares = 0n;
  for (const t of trades) {
    if (t.type === 'BUY') {
      cumCash += t.totalCents;
      cumShares += t.shares;
    } else {
      cumCash -= t.totalCents;
      cumShares -= t.shares;
    }
  }
  console.log(
    `[ok]   synthetic cumulative drift: cashIn=${cumCash.toString()} cents, sharesOut=${cumShares.toString()} shares (target 0).`,
  );

  // Sanity check the AMM formula expectations.
  if (TOTAL_SUPPLY * VIRTUAL_RESERVE_CENTS <= 0n) {
    throw new Error('config imports failed');
  }

  console.log('\nDone. Refresh $CASOA — chart should now span 36h.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
