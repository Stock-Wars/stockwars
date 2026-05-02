import type { FastifyBaseLogger } from 'fastify';
import { env } from '../config.js';
import { prisma } from '../lib/prisma.js';
import { computeDisplayedPosition, syncEntryToResend } from '../services/waitlist.js';

const RETRY_INTERVAL_MS = 60 * 1000; // every minute
const BATCH_SIZE = 25;

/**
 * Background retry for waitlist entries whose Resend sync failed
 * during the signup hot path. The signup endpoint never blocks on
 * a Resend outage — rows persist with `syncedToResend=false` and
 * this job picks them up. Idempotent at the row level via the
 * `syncedToResend` flag, so a successful retry won't double-send.
 *
 * Capped batch size keeps a backlog from overwhelming the Resend
 * rate limit in any single tick. With 25 rows / minute we drain
 * 1500 entries per hour, which is well above realistic backfill
 * rates for a TikTok-driven waitlist.
 */
export function scheduleWaitlistResendRetry(log: FastifyBaseLogger): NodeJS.Timeout | null {
  if (env.NODE_ENV === 'test') return null;
  log.info('[waitlist-retry] scheduler armed (every 60s, batch 25)');
  return setInterval(() => {
    runOnce(log).catch((err) => log.error({ err }, '[waitlist-retry] tick failed'));
  }, RETRY_INTERVAL_MS);
}

async function runOnce(log: FastifyBaseLogger): Promise<void> {
  const stuck = await prisma.waitlistEntry.findMany({
    where: { syncedToResend: false },
    orderBy: { createdAt: 'asc' },
    take: BATCH_SIZE,
  });
  if (stuck.length === 0) return;

  const totalSignups = await prisma.waitlistEntry.count();
  const base = env.APP_URL.replace(/\/$/, '');

  for (const entry of stuck) {
    const referralUrl = `${base}/w/${entry.referralCode}`;
    const position = computeDisplayedPosition(entry.joinPosition, entry.positionBumps);
    try {
      await syncEntryToResend(entry.id, { position, referralUrl, totalSignups }, log);
    } catch (err) {
      log.warn(
        { err, email: entry.email, entryId: entry.id },
        '[waitlist-retry] still failing — leaving for next tick',
      );
    }
  }
}
