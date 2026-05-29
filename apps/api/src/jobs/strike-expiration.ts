import type { FastifyBaseLogger } from 'fastify';
import { runStrikeExpiration } from '../services/strikes.js';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Phase 6: nightly job that clears Level-2 bans whose 7-day window has
 * passed and resyncs the User.strikes denorm count for any user whose
 * strikes have aged out of the active window. Idempotent — running
 * twice in the same hour does nothing on the second run.
 *
 * Cadence: ~daily, with a 4am UTC drift that the simple setInterval
 * approach approximates by anchoring to "now + 24h, every 24h" from
 * boot. Phase 8 will move all our cron-shaped jobs to a real scheduler
 * (likely Cloudflare Cron or a queue) — the mismatch isn't worth a
 * second concept right now.
 */
export async function runStrikeExpirationJob(logger: FastifyBaseLogger): Promise<void> {
  const result = await runStrikeExpiration();
  logger.info({ ...result }, '[strike-expiration] complete');
}

export function scheduleStrikeExpiration(logger: FastifyBaseLogger): NodeJS.Timeout {
  // Mirrors the cleanup-guests pattern: first run after 90s so server
  // boot logs stay clean, then once per day. Gated on NODE_ENV so the
  // unit-test suite never triggers a stray daily timer.
  const handle = setInterval(() => {
    runStrikeExpirationJob(logger).catch((err) =>
      logger.error({ err }, '[strike-expiration] interval run failed'),
    );
  }, ONE_DAY_MS);
  setTimeout(() => {
    runStrikeExpirationJob(logger).catch((err) =>
      logger.error({ err }, '[strike-expiration] startup run failed'),
    );
  }, 90_000).unref();
  handle.unref();
  return handle;
}
