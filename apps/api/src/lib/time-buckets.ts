/**
 * Phase 4 — shared UTC time-bucket helpers used by the trade
 * service (cost basis bucketing), leaderboards, discovery feed, and
 * the weekly reset / trade-window cleanup jobs. Centralized so
 * "what week is now in" is computed exactly one way everywhere.
 *
 * Week definition: Sunday 00:00 UTC. Picked because it matches the
 * spec's snapshot cadence (`weeklyReset` runs Sundays 00:00 UTC) and
 * is a stable point that doesn't shift across DST anywhere.
 */

const ONE_HOUR_MS = 60 * 60 * 1000;
const ONE_DAY_MS = 24 * ONE_HOUR_MS;

/** Top of the hour (UTC) the given instant falls into. */
export function hourBucket(at: Date = new Date()): Date {
  const ms = at.getTime();
  return new Date(ms - (ms % ONE_HOUR_MS));
}

/** Sunday 00:00 UTC of the week the given instant falls into. */
export function weekStart(at: Date = new Date()): Date {
  // Date.UTC understands a negative day-of-month as "rewind into prior
  // month", which lets us subtract days without DST or month-boundary
  // edge cases.
  const day = at.getUTCDay(); // 0 = Sunday
  return new Date(
    Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate() - day, 0, 0, 0, 0),
  );
}

/** Sunday 00:00 UTC one full week after `start`. */
export function weekEnd(start: Date): Date {
  return new Date(start.getTime() + 7 * ONE_DAY_MS);
}

/**
 * The Sunday 00:00 UTC of the week that just finished — i.e. the
 * week the snapshot job is recording when it fires at the new
 * week's 00:00 boundary. This is `weekStart(now) - 7 days`.
 */
export function previousWeekStart(at: Date = new Date()): Date {
  return new Date(weekStart(at).getTime() - 7 * ONE_DAY_MS);
}

/** Date `daysAgo` days before `from`, preserving instant-of-day in UTC. */
export function daysAgo(daysAgoCount: number, from: Date = new Date()): Date {
  return new Date(from.getTime() - daysAgoCount * ONE_DAY_MS);
}
