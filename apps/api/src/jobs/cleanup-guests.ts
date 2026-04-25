import type { FastifyBaseLogger } from 'fastify';
import { clerkEnabled, env } from '../config.js';
import { getClerkClient } from '../lib/clerk.js';
import { prisma } from '../lib/prisma.js';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const INACTIVITY_DAYS = 90;

/**
 * Deletes guest accounts that haven't seen a session in the last 90 days.
 *
 * Policy:
 *   - "guest" = User with `accountClaimedAt: null` (never added a real email)
 *   - Deletion is fired via Clerk; the resulting `user.deleted` webhook flips
 *     our row to isBanned=true, banReason='self-deleted' so trade history FKs
 *     stay intact. We never hard-delete the User row.
 *   - Set CLEANUP_DRY_RUN=true to log without calling Clerk.
 */
export async function runGuestCleanup(logger: FastifyBaseLogger): Promise<{
  found: number;
  deleted: number;
  skippedDryRun: boolean;
}> {
  const cutoff = new Date(Date.now() - INACTIVITY_DAYS * ONE_DAY_MS);
  const candidates = await prisma.user.findMany({
    where: {
      accountClaimedAt: null,
      isBanned: false,
      lastSessionAt: { lt: cutoff },
      clerkId: { not: null },
    },
    select: { id: true, clerkId: true, username: true },
  });

  if (env.CLEANUP_DRY_RUN) {
    logger.info({ candidates: candidates.length }, '[cleanup-guests] dry-run');
    return { found: candidates.length, deleted: 0, skippedDryRun: true };
  }

  if (!clerkEnabled) {
    logger.warn('[cleanup-guests] Clerk not configured; skipping');
    return { found: candidates.length, deleted: 0, skippedDryRun: true };
  }

  const clerk = getClerkClient();
  let deleted = 0;
  for (const u of candidates) {
    if (!u.clerkId) continue;
    try {
      await clerk.users.deleteUser(u.clerkId);
      deleted++;
      logger.info({ userId: u.id, username: u.username }, '[cleanup-guests] deleted');
    } catch (err) {
      logger.error({ err, userId: u.id }, '[cleanup-guests] delete failed');
    }
  }
  return { found: candidates.length, deleted, skippedDryRun: false };
}

export function scheduleGuestCleanup(logger: FastifyBaseLogger): NodeJS.Timeout {
  // Daily cadence; first run after 1 minute so server boot logs stay clean.
  const handle = setInterval(() => {
    runGuestCleanup(logger).catch((err) =>
      logger.error({ err }, '[cleanup-guests] interval run failed'),
    );
  }, ONE_DAY_MS);
  setTimeout(() => {
    runGuestCleanup(logger).catch((err) =>
      logger.error({ err }, '[cleanup-guests] startup run failed'),
    );
  }, 60_000).unref();
  handle.unref();
  return handle;
}
