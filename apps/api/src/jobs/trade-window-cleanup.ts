import type { FastifyBaseLogger } from 'fastify';
import { prisma } from '../lib/prisma.js';
import { daysAgo } from '../lib/time-buckets.js';

const ONE_HOUR_MS = 60 * 60 * 1000;
// 8 days = 24h of live trending data + 7 day weekly window + a small
// safety margin in case the weekly snapshot runs late.
const RETENTION_DAYS = 8;

/**
 * Phase 4 — prune StockTradeWindow rows older than 8 days. Discovery
 * + leaderboards only ever look at the last 24 hours (trending) or
 * the current week (top stocks); we keep one extra day so the weekly
 * snapshot job can still recompute its bucket sum if it fires late.
 *
 * TODO: move to BullMQ when we get a queue infra story.
 */
export async function runTradeWindowCleanup(
  logger: FastifyBaseLogger,
): Promise<{ deleted: number }> {
  const cutoff = daysAgo(RETENTION_DAYS);
  const result = await prisma.stockTradeWindow.deleteMany({
    where: { hourBucket: { lt: cutoff } },
  });
  logger.info(
    { deleted: result.count, cutoff: cutoff.toISOString() },
    '[trade-window-cleanup] pruned',
  );
  return { deleted: result.count };
}

/**
 * Daily cadence. Tick every hour and fire when the wall clock crosses
 * 04:00 UTC. The hourly granularity keeps boot logic simple and
 * makes a missed tick cost at most an hour.
 */
export function scheduleTradeWindowCleanup(logger: FastifyBaseLogger): NodeJS.Timeout {
  let lastFiredOnDay: string | null = null;
  const tick = () => {
    const now = new Date();
    const dayKey = `${now.getUTCFullYear()}-${now.getUTCMonth()}-${now.getUTCDate()}`;
    if (lastFiredOnDay === dayKey) return;
    if (now.getUTCHours() < 4) return;
    lastFiredOnDay = dayKey;
    runTradeWindowCleanup(logger).catch((err) =>
      logger.error({ err }, '[trade-window-cleanup] interval run failed'),
    );
  };
  const handle = setInterval(tick, ONE_HOUR_MS);
  setTimeout(tick, 60_000).unref();
  handle.unref();
  return handle;
}
