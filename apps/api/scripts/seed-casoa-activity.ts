import { generateUniqueReferralCode } from '../src/lib/codes.js';
/**
 * One-shot seed: makes the $CASOA stock ("CREATE A STOCK OF ANYTHING")
 * look like it's already going viral. Inserts:
 *
 *   - 14 synthetic users (marked `isBot: true` so admin tools can find /
 *     wipe them later via the existing `scripts/remove-bot-content.ts`)
 *   - ~30 buys + a handful of profit-taking sells routed through
 *     executeBuy / executeSell so the bonding curve, holdings,
 *     balances, P&L, and price history all stay consistent
 *   - 30 likes (14 bot traders + 16 lurker likers) via toggleStockLike
 *     so the creator-notification + likeCount denorm both stay correct
 *   - A thread of comments with replies that all reference the meta
 *     joke (a stock of "create a stock of anything")
 *   - A few PUMP / SEND / HOLD reactions on the top comments
 *
 * Idempotent: if any of these bots already has a comment on $CASOA
 * we exit early. Re-running after a partial failure is safe — every
 * user upsert is checked, every trade uses an idempotency key.
 *
 * Run with:
 *   pnpm --filter @stockwars/api tsx scripts/seed-casoa-activity.ts
 */
import { prisma } from '../src/lib/prisma.js';
import { setReaction } from '../src/services/reactions.js';
import { toggleStockLike } from '../src/services/stock-engagement.js';
import { executeBuy, executeSell, flushPendingTradeSideEffects } from '../src/services/trades.js';

const TICKER = 'CASOA';

// Top up each bot with a fat starting balance so $50–$800 trades land
// without bumping into MIN_TRADE_CENTS or insufficient-funds errors as
// the curve steepens.
const BOT_STARTING_CENTS = 50_000_00n; // $50,000

type BotSeed = { username: string };

// Mix of meme-y handles with the cadence you'd actually see on the
// real product (lowercase, numbers, underscores, no caps).
const TRADER_BOTS: BotSeed[] = [
  { username: 'maya_g' },
  { username: 'kj_traded' },
  { username: 'noah_rps' },
  { username: 'sam_dx' },
  { username: 'dre_2k' },
  { username: '_will4' },
  { username: 'meme_baron' },
  { username: 'stocktok_dev' },
  { username: 'youngsignal' },
  { username: 'lila_bag' },
  { username: 'jonas_pump' },
  { username: 'ava.rly' },
  { username: 'tev_runs_it' },
  { username: 'reesedumps' },
];

// Lurker accounts that only like, never trade. Padding the like count
// past the trader-count makes the "viewed by way more people than
// holders" ratio read right.
const LURKER_BOTS: BotSeed[] = [
  { username: 'pricedinapp' },
  { username: 'taemo_bear' },
  { username: 'cashflowkid' },
  { username: 'roomtmp' },
  { username: 'tashabraids' },
  { username: 'kbeats9' },
  { username: 'fadedjared' },
  { username: 'noha_p' },
  { username: 'rxnata' },
  { username: 'colechart' },
  { username: 'mariposa.fi' },
  { username: 'devontherun' },
  { username: 'sleepydom' },
  { username: 'evvve' },
  { username: '21eyedmel' },
  { username: 'kyriestmt' },
];

type TradeStep =
  | { kind: 'buy'; bot: string; cents: bigint }
  | { kind: 'sell-cash'; bot: string; cents: bigint };

// Hand-shaped so the curve pumps hard (steady $25–$800 buys) with a
// few profit-takers near the top. Total cashIn after this script ends
// is roughly $7K which puts the curve well into "real activity" range
// without crossing the $25K listing threshold (LISTING_THRESHOLD_CENTS).
const TRADE_SCRIPT: TradeStep[] = [
  { kind: 'buy', bot: 'maya_g', cents: 50_00n },
  { kind: 'buy', bot: '_will4', cents: 75_00n },
  { kind: 'buy', bot: 'meme_baron', cents: 200_00n },
  { kind: 'buy', bot: 'stocktok_dev', cents: 120_00n },
  { kind: 'buy', bot: 'noah_rps', cents: 80_00n },
  { kind: 'buy', bot: 'kj_traded', cents: 300_00n },
  { kind: 'buy', bot: 'sam_dx', cents: 65_00n },
  { kind: 'buy', bot: 'youngsignal', cents: 250_00n },
  { kind: 'buy', bot: 'lila_bag', cents: 40_00n },
  { kind: 'buy', bot: 'maya_g', cents: 100_00n },
  { kind: 'buy', bot: 'meme_baron', cents: 450_00n },
  { kind: 'buy', bot: 'dre_2k', cents: 150_00n },
  { kind: 'buy', bot: 'jonas_pump', cents: 90_00n },
  { kind: 'buy', bot: 'ava.rly', cents: 175_00n },
  { kind: 'buy', bot: 'tev_runs_it', cents: 60_00n },
  { kind: 'buy', bot: 'stocktok_dev', cents: 220_00n },
  { kind: 'sell-cash', bot: 'lila_bag', cents: 15_00n },
  { kind: 'buy', bot: 'kj_traded', cents: 500_00n },
  { kind: 'buy', bot: 'reesedumps', cents: 35_00n },
  { kind: 'buy', bot: 'youngsignal', cents: 300_00n },
  { kind: 'sell-cash', bot: 'sam_dx', cents: 25_00n },
  { kind: 'buy', bot: 'noah_rps', cents: 110_00n },
  { kind: 'buy', bot: '_will4', cents: 160_00n },
  { kind: 'buy', bot: 'maya_g', cents: 200_00n },
  { kind: 'buy', bot: 'jonas_pump', cents: 70_00n },
  { kind: 'sell-cash', bot: 'dre_2k', cents: 40_00n },
  { kind: 'buy', bot: 'meme_baron', cents: 800_00n },
  { kind: 'buy', bot: 'ava.rly', cents: 95_00n },
  { kind: 'sell-cash', bot: 'tev_runs_it', cents: 20_00n },
  { kind: 'buy', bot: 'stocktok_dev', cents: 250_00n },
];

type CommentSeed = {
  bot: string;
  body: string;
  replies?: { bot: string; body: string }[];
  reactions?: { bot: string; type: 'PUMP' | 'SEND' | 'HOLD' | 'REKT' }[];
};

// Voice rules from CLAUDE.md: chill teen, not corpspeak. No emojis.
// Pump-leaning but not uniform — mix in some skepticism so the thread
// reads like a real comment section, not a hype bot farm.
const COMMENT_SCRIPT: CommentSeed[] = [
  {
    bot: 'meme_baron',
    body: 'a stock of the make-a-stock button. peak engineering',
    reactions: [
      { bot: 'kj_traded', type: 'PUMP' },
      { bot: 'maya_g', type: 'SEND' },
      { bot: 'youngsignal', type: 'PUMP' },
      { bot: 'jonas_pump', type: 'PUMP' },
    ],
    replies: [
      { bot: 'stocktok_dev', body: 'recursion is the only alpha left' },
      { bot: 'maya_g', body: 'someone is gonna make a stock of THIS stock' },
    ],
  },
  {
    bot: 'kj_traded',
    body: "in at $0.0001 obviously. catch me at the top or don't catch me at all",
    reactions: [
      { bot: 'meme_baron', type: 'SEND' },
      { bot: '_will4', type: 'PUMP' },
    ],
  },
  {
    bot: 'maya_g',
    body: 'this is so meta i actually need a sit down',
    replies: [{ bot: 'noah_rps', body: 'sit down AND buy more. mandatory' }],
  },
  {
    bot: 'youngsignal',
    body: 'first $CASOA holders are gonna be insufferable forever and you know what. earned',
    reactions: [
      { bot: 'meme_baron', type: 'PUMP' },
      { bot: 'jonas_pump', type: 'HOLD' },
    ],
  },
  { bot: 'sam_dx', body: 'sold 15 bucks to lock in lunch money. still holding the bag mostly' },
  {
    bot: '_will4',
    body: "explained $CASOA to my mom. she said 'so it's a stock of the app' and walked away",
    reactions: [
      { bot: 'maya_g', type: 'SEND' },
      { bot: 'reesedumps', type: 'PUMP' },
    ],
  },
  { bot: 'jonas_pump', body: 'never selling. this is the constitution stock of the app' },
  {
    bot: 'stocktok_dev',
    body: 'whoever launched this just printed the inception of the entire platform',
    replies: [
      {
        bot: 'ava.rly',
        body: 'genuinely the funniest ticker ive seen on here',
      },
    ],
  },
  { bot: 'dre_2k', body: 'took a small profit, leaving the rest to ride. cope harder $MONDAY' },
  { bot: 'lila_bag', body: 'sold the spike then immediately bought back like an idiot' },
  {
    bot: 'noah_rps',
    body: 'pumping a stock about pumping stocks. we are the joke. we ARE the platform',
    reactions: [{ bot: 'meme_baron', type: 'PUMP' }],
  },
  {
    bot: 'ava.rly',
    body: 'why is this up 600% i literally just got here',
    replies: [{ bot: 'kj_traded', body: 'you are late. you are also early. embrace it' }],
  },
  { bot: 'tev_runs_it', body: 'tiny sell to fund my $GYATT bag. spreading the wealth' },
  {
    bot: 'reesedumps',
    body: 'I literally only buy ironic stocks and this is the platonic ideal',
  },
];

function makeReferralCode(username: string): string {
  // Same deterministic 8-char code helper used by seed-featured-stocks.
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let hash = 2166136261;
  for (let i = 0; i < username.length; i += 1) {
    hash ^= username.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  let n = hash >>> 0;
  let code = '';
  for (let i = 0; i < 8; i += 1) {
    code += alphabet[n % alphabet.length] ?? 'A';
    n = Math.floor(n / alphabet.length);
  }
  return code;
}

async function ensureBot(username: string): Promise<{ id: string; username: string }> {
  const existing = await prisma.user.findUnique({
    where: { username },
    select: { id: true, username: true, cashBalance: true },
  });
  if (existing) {
    if (existing.cashBalance < BOT_STARTING_CENTS) {
      await prisma.user.update({
        where: { id: existing.id },
        data: { cashBalance: BOT_STARTING_CENTS, isBot: true, accountClaimedAt: new Date() },
      });
    }
    return { id: existing.id, username: existing.username };
  }
  // referralCode has a global unique constraint — make sure the
  // deterministic hash doesn't collide with an already-seeded bot.
  let referralCode = makeReferralCode(username);
  const dupe = await prisma.user.findUnique({ where: { referralCode } });
  if (dupe) referralCode = await generateUniqueReferralCode(prisma);
  const created = await prisma.user.create({
    data: {
      username,
      clerkId: `seed-casoa:${username}`,
      cashBalance: BOT_STARTING_CENTS,
      isBot: true,
      accountClaimedAt: new Date(),
      referralCode,
    },
    select: { id: true, username: true },
  });
  return created;
}

async function main() {
  const stock = await prisma.stock.findUnique({
    where: { ticker: TICKER },
    select: { id: true, ticker: true, displayName: true, creatorId: true, status: true },
  });
  if (!stock) {
    console.error(`[fail] $${TICKER} not found. Create the stock in the UI first.`);
    process.exit(1);
  }
  if (stock.status !== 'ACTIVE' && stock.status !== 'LISTED') {
    console.error(`[fail] $${TICKER} is in status ${stock.status}; cannot trade.`);
    process.exit(1);
  }
  console.log(`Found $${stock.ticker} (${stock.id}). Seeding viral activity…`);

  // Provision (or top up) every bot — traders + lurkers.
  const allSeeds = [...TRADER_BOTS, ...LURKER_BOTS];
  const botsByUsername = new Map<string, { id: string; username: string }>();
  for (const seed of allSeeds) {
    const bot = await ensureBot(seed.username);
    botsByUsername.set(seed.username, bot);
  }
  console.log(`[ok]   Provisioned ${botsByUsername.size} bots.`);

  // Idempotency anchor: if any bot already commented on $CASOA, assume
  // this script has already run successfully against this stock and
  // bail before we duplicate the activity.
  const traderIds = TRADER_BOTS.map((t) => botsByUsername.get(t.username)?.id ?? '').filter(
    Boolean,
  );
  const priorComment = await prisma.comment.findFirst({
    where: { stockId: stock.id, userId: { in: traderIds } },
    select: { id: true },
  });
  if (priorComment) {
    console.log('[skip] $CASOA already has bot comments — assuming seeded. Done.');
    return;
  }

  // --- TRADES -------------------------------------------------------
  let buys = 0;
  let sells = 0;
  for (const step of TRADE_SCRIPT) {
    const bot = botsByUsername.get(step.bot);
    if (!bot) {
      console.warn(`[warn] bot ${step.bot} not provisioned, skipping trade`);
      continue;
    }
    try {
      if (step.kind === 'buy') {
        await executeBuy({
          userId: bot.id,
          stockId: stock.id,
          mode: 'cash',
          amount: step.cents,
          // Trade.id derived from this key — re-runs collide safely on
          // the existing row instead of double-spending.
          idempotencyKey: `seed-casoa-${step.bot}-buy-${buys}`,
        });
        buys += 1;
      } else {
        await executeSell({
          userId: bot.id,
          stockId: stock.id,
          mode: 'cash',
          amount: step.cents,
          idempotencyKey: `seed-casoa-${step.bot}-sell-${sells}`,
        });
        sells += 1;
      }
    } catch (err) {
      // Don't bail on a single failed step — log it and move on so the
      // rest of the script (likes, comments) still seeds.
      console.warn(
        `[warn] ${step.kind} @${step.bot} $${(Number(step.cents) / 100).toFixed(2)} failed:`,
        err instanceof Error ? err.message : err,
      );
    }
  }
  console.log(`[ok]   Trades: ${buys} buys, ${sells} sells.`);

  // Drain trade-side effects (priceHistory rows, badge writes,
  // trending bucket upserts) before moving on so the script's exit
  // doesn't cut off in-flight DB work.
  await flushPendingTradeSideEffects();

  // --- LIKES --------------------------------------------------------
  // toggleStockLike is idempotent only in the sense that calling it
  // twice in a row toggles back off — so we check first and skip if
  // already liked. Likes come from EVERY bot (traders + lurkers).
  let likes = 0;
  for (const seed of allSeeds) {
    const bot = botsByUsername.get(seed.username);
    if (!bot) continue;
    const existing = await prisma.stockLike.findUnique({
      where: { userId_stockId: { userId: bot.id, stockId: stock.id } },
      select: { id: true },
    });
    if (existing) continue;
    try {
      await toggleStockLike({ userId: bot.id, userName: bot.username, stockId: stock.id });
      likes += 1;
    } catch (err) {
      console.warn(
        `[warn] like @${seed.username} failed:`,
        err instanceof Error ? err.message : err,
      );
    }
  }
  console.log(`[ok]   Likes: +${likes}.`);

  // --- VIEWS --------------------------------------------------------
  // One StockView row per bot bumps the viewer count to a believable
  // number for the like/view ratio. Direct insert + denorm update —
  // skipping the recordStockView service because it does a rate-limit
  // dance we don't need for a seed.
  let views = 0;
  for (const seed of allSeeds) {
    const bot = botsByUsername.get(seed.username);
    if (!bot) continue;
    try {
      const existing = await prisma.stockView.findUnique({
        where: { userId_stockId: { userId: bot.id, stockId: stock.id } },
        select: { id: true },
      });
      if (existing) continue;
      await prisma.$transaction([
        prisma.stockView.create({ data: { userId: bot.id, stockId: stock.id } }),
        prisma.stock.update({
          where: { id: stock.id },
          data: { viewerCount: { increment: 1 } },
        }),
      ]);
      views += 1;
    } catch (err) {
      console.warn(
        `[warn] view @${seed.username} failed:`,
        err instanceof Error ? err.message : err,
      );
    }
  }
  console.log(`[ok]   Views: +${views}.`);

  // --- COMMENTS + REPLIES + REACTIONS -------------------------------
  // Direct prisma.comment.create instead of going through createComment
  // for two reasons:
  //   (1) the service-layer 5s per-user rate limit would trip authors
  //       who post a reply and a top-level inside the same script run.
  //   (2) we don't want the stock creator's bell to fan out 14
  //       COMMENT_ON_HELD_STOCK notifications for synthetic activity.
  // Reactions still go through setReaction so REACTION_ON_YOUR_COMMENT
  // bell rows land on the (bot) comment authors — those notifications
  // stay inside the bot population and don't spam the real creator.
  //
  // Comments are spread across the past 18 hours so the thread reads
  // like activity that built up overnight rather than a single instant.
  let comments = 0;
  let replies = 0;
  let reactions = 0;
  const COMMENT_SPREAD_MS = 18 * 60 * 60 * 1000;
  const startedAt = Date.now() - COMMENT_SPREAD_MS;
  for (let i = 0; i < COMMENT_SCRIPT.length; i += 1) {
    const seed = COMMENT_SCRIPT[i];
    if (!seed) continue;
    const author = botsByUsername.get(seed.bot);
    if (!author) {
      console.warn(`[warn] commenter ${seed.bot} not provisioned, skipping`);
      continue;
    }
    const parentTimestamp = new Date(
      startedAt + Math.floor((i / COMMENT_SCRIPT.length) * COMMENT_SPREAD_MS),
    );
    let parentId: string | null = null;
    try {
      const created = await prisma.comment.create({
        data: {
          userId: author.id,
          stockId: stock.id,
          body: seed.body,
          createdAt: parentTimestamp,
        },
        select: { id: true },
      });
      parentId = created.id;
      comments += 1;
    } catch (err) {
      console.warn(`[warn] comment @${seed.bot} failed:`, err instanceof Error ? err.message : err);
      continue;
    }
    let replyOffset = 1;
    for (const reply of seed.replies ?? []) {
      const replier = botsByUsername.get(reply.bot);
      if (!replier) continue;
      try {
        await prisma.comment.create({
          data: {
            userId: replier.id,
            stockId: stock.id,
            body: reply.body,
            parentId,
            // Drip the replies in a few minutes after the parent so
            // the thread looks like conversation, not a single instant.
            createdAt: new Date(parentTimestamp.getTime() + replyOffset * 7 * 60 * 1000),
          },
        });
        replyOffset += 1;
        replies += 1;
      } catch (err) {
        console.warn(
          `[warn] reply @${reply.bot} failed:`,
          err instanceof Error ? err.message : err,
        );
      }
    }
    for (const reaction of seed.reactions ?? []) {
      const reactor = botsByUsername.get(reaction.bot);
      if (!reactor || !parentId) continue;
      try {
        await setReaction({
          userId: reactor.id,
          userName: reactor.username,
          commentId: parentId,
          type: reaction.type,
        });
        reactions += 1;
      } catch (err) {
        console.warn(
          `[warn] reaction ${reaction.type} @${reaction.bot} failed:`,
          err instanceof Error ? err.message : err,
        );
      }
    }
  }
  console.log(
    `[ok]   Comments: ${comments} top-level, ${replies} replies, ${reactions} reactions.`,
  );

  console.log('\nDone seeding $CASOA viral activity.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
