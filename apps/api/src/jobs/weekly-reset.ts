import type { LeaderboardCategory, Prisma } from '@stockwars/db';
import type { FastifyBaseLogger } from 'fastify';
import { prisma } from '../lib/prisma.js';
import { previousWeekStart, weekEnd } from '../lib/time-buckets.js';
import { awardBadge } from '../services/badges.js';

const ONE_HOUR_MS = 60 * 60 * 1000;

/**
 * Phase 4 — weekly reset.
 *
 * Runs Sunday 00:00 UTC. For each weekly category, snapshots the
 * standings of the week THAT JUST ENDED into
 * WeeklyLeaderboardSnapshot, keyed by `(weekStart, category)` —
 * which is unique, so re-running the job is idempotent. We don't
 * mutate underlying tables: RealizedPnl rows live forever (boards
 * filter by weekStart), and StockTradeWindow rolls off via the
 * separate cleanup job.
 *
 * Snapshots make a past week stay viewable forever even after the
 * sources roll off or schemas evolve. Entries column is opaque
 * JSON so we can change shapes without a migration.
 *
 * TODO: move to BullMQ when we get a queue infra story.
 */

type SnapshotEntry = {
  rank: number;
  userId?: string;
  stockId?: string;
  name: string;
  // String-encoded BigInt cents OR plain number — kept loose so each
  // category can ship its native shape.
  value: string;
};

export async function runWeeklyReset(
  logger: FastifyBaseLogger,
  now: Date = new Date(),
): Promise<{ snapshotted: LeaderboardCategory[] }> {
  // The week we're snapshotting ENDED at the most recent Sunday
  // 00:00 UTC — which is `weekStart(now)` if `now` is exactly
  // boundary or just past it. Use `previousWeekStart` to be safe
  // when the job fires a few seconds late.
  const startOfFinishedWeek = previousWeekStart(now);
  const endOfFinishedWeek = weekEnd(startOfFinishedWeek);

  const snapshotted: LeaderboardCategory[] = [];

  // We snapshot up to 100 — enough for a leaderboard archive page
  // to show "top 100 of week W" without paginating archived data.
  const SNAPSHOT_LIMIT = 100;

  // For the categories whose live computation reads "current week",
  // we temporarily query against the FINISHED week by re-using the
  // same code paths through a small "ranked at boundary" trick:
  // weekStart() is called inside the services, so the job fires AT
  // the boundary moment when the finished week IS the current week
  // for one tick. To be robust against late firings we instead
  // build the snapshot data directly here, keyed on the finished
  // week's weekStart — duplicating the small amount of logic is
  // worth not having to thread the week boundary through service
  // signatures everywhere.
  await Promise.all([
    snapshotTraders(startOfFinishedWeek, SNAPSHOT_LIMIT, logger).then((cat) =>
      cat ? snapshotted.push(cat) : null,
    ),
    snapshotCreators(startOfFinishedWeek, SNAPSHOT_LIMIT, logger).then((cat) =>
      cat ? snapshotted.push(cat) : null,
    ),
    snapshotStocks(startOfFinishedWeek, endOfFinishedWeek, SNAPSHOT_LIMIT, logger).then((cat) =>
      cat ? snapshotted.push(cat) : null,
    ),
  ]);

  return { snapshotted };
}

async function snapshotTraders(
  startOfFinishedWeek: Date,
  limit: number,
  logger: FastifyBaseLogger,
): Promise<LeaderboardCategory | null> {
  const grouped = await prisma.realizedPnl.groupBy({
    by: ['userId'],
    where: { weekStart: startOfFinishedWeek },
    _sum: { amountCents: true },
    orderBy: { _sum: { amountCents: 'desc' } },
    take: limit,
  });
  if (grouped.length === 0) return null;

  const users = await prisma.user.findMany({
    where: { id: { in: grouped.map((g) => g.userId) } },
    select: { id: true, username: true, isDeleted: true },
  });
  const usersById = new Map(users.map((u) => [u.id, u]));

  const entries: SnapshotEntry[] = grouped.map((g, i) => {
    const u = usersById.get(g.userId);
    return {
      rank: i + 1,
      userId: g.userId,
      name: u ? (u.isDeleted ? 'deleted' : u.username) : 'deleted',
      value: (g._sum.amountCents ?? 0n).toString(),
    };
  });

  const result = await persistSnapshot('TOP_TRADERS_WEEKLY', startOfFinishedWeek, entries, logger);

  // Phase 7 follow-on: top 5 finishers earn Platinum (grind path).
  // awardBadge is idempotent — already-Platinum users no-op silently.
  // Skip soft-deleted users; they're rendered as "deleted" but
  // shouldn't accrue badges. SnapshotEntry's userId is optional
  // (other categories key on stockId), so narrow before passing.
  for (const entry of entries.slice(0, 5)) {
    if (!entry.userId) continue;
    const u = usersById.get(entry.userId);
    if (!u || u.isDeleted) continue;
    try {
      await awardBadge(entry.userId, 'PLATINUM', 'GRIND');
    } catch (err) {
      logger.warn({ err, userId: entry.userId }, '[weekly-reset] platinum award failed');
    }
  }

  return result;
}

async function snapshotCreators(
  startOfFinishedWeek: Date,
  limit: number,
  logger: FastifyBaseLogger,
): Promise<LeaderboardCategory | null> {
  // Same in-memory aggregation as topCreators(), but bounded to
  // the finished week instead of "now".
  const endOfFinishedWeek = weekEnd(startOfFinishedWeek);
  const windows = await prisma.stockTradeWindow.findMany({
    where: { hourBucket: { gte: startOfFinishedWeek, lt: endOfFinishedWeek } },
    select: {
      cashFlowCents: true,
      stock: { select: { creatorId: true } },
    },
  });
  if (windows.length === 0) return null;

  const byCreator = new Map<string, bigint>();
  for (const w of windows) {
    const cid = w.stock.creatorId;
    byCreator.set(cid, (byCreator.get(cid) ?? 0n) + w.cashFlowCents);
  }
  const ranked = [...byCreator.entries()]
    .sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0))
    .slice(0, limit);

  const users = await prisma.user.findMany({
    where: { id: { in: ranked.map(([id]) => id) } },
    select: { id: true, username: true, isDeleted: true },
  });
  const usersById = new Map(users.map((u) => [u.id, u]));

  const entries: SnapshotEntry[] = ranked.map(([userId, sum], i) => {
    const u = usersById.get(userId);
    return {
      rank: i + 1,
      userId,
      name: u ? (u.isDeleted ? 'deleted' : u.username) : 'deleted',
      value: sum.toString(),
    };
  });

  return persistSnapshot('TOP_CREATORS_WEEKLY', startOfFinishedWeek, entries, logger);
}

async function snapshotStocks(
  startOfFinishedWeek: Date,
  endOfFinishedWeek: Date,
  limit: number,
  logger: FastifyBaseLogger,
): Promise<LeaderboardCategory | null> {
  const grouped = await prisma.stockTradeWindow.groupBy({
    by: ['stockId'],
    where: { hourBucket: { gte: startOfFinishedWeek, lt: endOfFinishedWeek } },
    _sum: { cashFlowCents: true },
    orderBy: { _sum: { cashFlowCents: 'desc' } },
    take: limit,
  });
  if (grouped.length === 0) return null;

  const stocks = await prisma.stock.findMany({
    where: { id: { in: grouped.map((g) => g.stockId) } },
    select: { id: true, ticker: true, displayName: true },
  });
  const stocksById = new Map(stocks.map((s) => [s.id, s]));

  const entries: SnapshotEntry[] = [];
  let rank = 1;
  for (const g of grouped) {
    const s = stocksById.get(g.stockId);
    if (!s) continue;
    entries.push({
      rank: rank++,
      stockId: s.id,
      name: `$${s.ticker} · ${s.displayName}`,
      value: (g._sum.cashFlowCents ?? 0n).toString(),
    });
  }

  return persistSnapshot('TOP_STOCKS_WEEKLY', startOfFinishedWeek, entries, logger);
}

/**
 * Idempotent insert. If a snapshot already exists for
 * (weekStart, category), the unique constraint kicks in and we
 * skip — re-running the job is a no-op.
 */
async function persistSnapshot(
  category: LeaderboardCategory,
  startOfFinishedWeek: Date,
  entries: SnapshotEntry[],
  logger: FastifyBaseLogger,
): Promise<LeaderboardCategory | null> {
  const endOfFinishedWeek = weekEnd(startOfFinishedWeek);
  try {
    await prisma.weeklyLeaderboardSnapshot.create({
      data: {
        weekStart: startOfFinishedWeek,
        weekEnd: endOfFinishedWeek,
        category,
        entries: entries as unknown as Prisma.InputJsonValue,
      },
    });
    logger.info(
      { category, weekStart: startOfFinishedWeek.toISOString(), count: entries.length },
      '[weekly-reset] snapshot written',
    );
    return category;
  } catch (err) {
    // P2002 = unique constraint violation. Treat as already-done
    // (idempotent re-run); rethrow anything else.
    if (
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code?: string }).code === 'P2002'
    ) {
      logger.debug(
        { category, weekStart: startOfFinishedWeek.toISOString() },
        '[weekly-reset] snapshot already present; skipping',
      );
      return null;
    }
    throw err;
  }
}

/**
 * Schedule via setInterval and unref so test processes that
 * happen to import the server module don't hang on the timer.
 * Following cleanup-guests.ts's pattern: tests build the app via
 * `buildApp()`, the schedulers only fire from `main()`.
 *
 * We tick HOURLY and check the wall clock — `setInterval` granularity
 * isn't precise enough for "exactly Sunday 00:00 UTC" but checking
 * once per hour is cheap and gives us a 60-minute miss window which
 * `previousWeekStart()` tolerates by always recording the snapshot
 * for the most recently finished Sunday boundary.
 */
export function scheduleWeeklyReset(logger: FastifyBaseLogger): NodeJS.Timeout {
  let lastFiredFor: number | null = null;
  const tick = () => {
    const now = new Date();
    const finishedWeek = previousWeekStart(now).getTime();
    // Only fire once per finished week. The fast-running first
    // iteration on boot (one minute after process start) will
    // record the previous-week snapshot if it isn't already
    // there; subsequent hourly ticks within the same week skip.
    if (lastFiredFor === finishedWeek) return;
    lastFiredFor = finishedWeek;
    runWeeklyReset(logger, now).catch((err) =>
      logger.error({ err }, '[weekly-reset] interval run failed'),
    );
  };
  const handle = setInterval(tick, ONE_HOUR_MS);
  setTimeout(tick, 60_000).unref();
  handle.unref();
  return handle;
}
