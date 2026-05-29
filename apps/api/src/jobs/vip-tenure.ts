import type { FastifyBaseLogger } from 'fastify';
import { prisma } from '../lib/prisma.js';
import { checkAndAwardPersistentTiers } from '../services/badges.js';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Phase 7 follow-on: daily VIP tenure increment job.
 *
 * For every user with an ACTIVE VIP_MONTHLY subscription whose
 * `currentPeriodEnd` is still in the future, bump
 * `cumulativeVipDays` by 1 and check whether they crossed the Gold
 * (90 days) or Platinum (365 days) thresholds.
 *
 * VIP_YEARLY users are intentionally excluded — yearly subscribers
 * get all 365 days credited up-front in the Stripe webhook handler
 * (`handleCheckoutCompleted` for the new sub, `handleInvoicePaid`
 * with `billing_reason=subscription_cycle` for renewals). Including
 * them here would double-credit.
 *
 * `vipDaysLastIncrementedAt` is updated on every successful
 * increment. There's no day-boundary gating against the same user
 * being double-incremented within 24h — the `setInterval` cadence
 * + the boot-only run ensure exactly one tick per day per process.
 * If we ever scale to multiple API replicas, we'll need a real
 * scheduler with leader election (flagged as a Phase 8 follow-on).
 */
export async function runVipTenureJob(logger: FastifyBaseLogger): Promise<void> {
  const users = await prisma.user.findMany({
    where: {
      isBanned: false,
      isDeleted: false,
      systemAccount: false,
      subscription: {
        status: 'ACTIVE',
        plan: 'VIP_MONTHLY',
        currentPeriodEnd: { gt: new Date() },
      },
    },
    select: { id: true },
  });
  let bumped = 0;
  let awarded = 0;
  for (const u of users) {
    await prisma.user.update({
      where: { id: u.id },
      data: {
        cumulativeVipDays: { increment: 1 },
        vipDaysLastIncrementedAt: new Date(),
      },
    });
    bumped += 1;
    // Best-effort tier check. A user crossing 90 days gets Gold, 365
    // days gets Platinum. The check is idempotent so a no-op for the
    // 88th day is harmless.
    try {
      await checkAndAwardPersistentTiers(u.id);
      awarded += 1;
    } catch (err) {
      logger.warn({ err, userId: u.id }, '[vip-tenure] tier check failed');
    }
  }
  logger.info({ bumped, awarded }, '[vip-tenure] complete');
}

export function scheduleVipTenure(logger: FastifyBaseLogger): NodeJS.Timeout {
  // Same boot-then-daily pattern as strike-expiration. NODE_ENV gate
  // is applied in server.ts at registration time.
  const handle = setInterval(() => {
    runVipTenureJob(logger).catch((err) =>
      logger.error({ err }, '[vip-tenure] interval run failed'),
    );
  }, ONE_DAY_MS);
  setTimeout(() => {
    runVipTenureJob(logger).catch((err) =>
      logger.error({ err }, '[vip-tenure] startup run failed'),
    );
  }, 90_000).unref();
  handle.unref();
  return handle;
}
