'use client';

import { useEffect, useState } from 'react';

/**
 * "Resets in 2d 5h 30m" pill rendered above weekly leaderboards.
 * Anchored to Sunday 00:00 UTC, which is the same boundary the
 * server's weekly-reset job uses (see apps/api/src/lib/time-buckets.ts).
 *
 * Updates once per minute — sub-minute precision adds visual noise
 * without changing what users learn from the figure.
 */
export function ResetCountdown() {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  // Match the toggle buttons' visual height (py-2) so the pill
  // sits on the same baseline as the period toggle next to it.
  const wrapperClass =
    'inline-flex items-center gap-2 rounded-full border border-border bg-brand-surfaceElev px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary';

  if (!now) {
    // First render is server-side / pre-hydration — render a stable
    // placeholder rather than a date that'd cause a hydration warning.
    return <div className={wrapperClass}>Resets weekly · Sunday 00:00 UTC</div>;
  }

  const remainingMs = nextSundayMidnightUtc(now).getTime() - now.getTime();
  return <div className={wrapperClass}>Resets in {formatRemaining(remainingMs)}</div>;
}

function nextSundayMidnightUtc(from: Date): Date {
  // Days until next Sunday (UTC). If today IS Sunday and we're
  // past 00:00, the "next" reset is 7 days away — never zero.
  const day = from.getUTCDay(); // 0 = Sun
  const daysUntil = day === 0 ? 7 : 7 - day;
  const next = new Date(
    Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + daysUntil, 0, 0, 0, 0),
  );
  return next;
}

function formatRemaining(ms: number): string {
  if (ms <= 0) return '0m';
  const totalMinutes = Math.floor(ms / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  // Days only when we have at least one — minutes-only for the last
  // hour so the UI doesn't show "0d 0h 14m" which reads worse than "14m".
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}
