import type { Prisma, PrismaClient } from '@stockwars/db';
import { prisma as defaultPrisma } from '../lib/prisma.js';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

// Frequency thresholds: how often the claim prompt is allowed to appear,
// based on dismissal count. Lower number = more frequent.
const PROMPT_DISMISS_TIERS = [
  { maxDismissals: 3, sessionInterval: 1 }, // 0-3 dismissals → every session
  { maxDismissals: 6, sessionInterval: 2 }, // 4-6 → every 2nd session
  { maxDismissals: Number.POSITIVE_INFINITY, sessionInterval: 3 }, // 7+ → every 3rd
] as const;

function intervalForDismissals(count: number): number {
  for (const tier of PROMPT_DISMISS_TIERS) {
    if (count <= tier.maxDismissals) return tier.sessionInterval;
  }
  return 3;
}

/**
 * Decides whether the "Save your progress" claim prompt should appear this session.
 *
 * Hard rules (from the Phase 1 spec):
 *   1. Claimed users → never.
 *   2. Day 1 of usage (firstSessionAt < 24h ago) → NEVER. First session is sacred.
 *   3. Otherwise dismissal-tier interval governs frequency.
 *   4. If a milestone has fired since the last prompt, treat as "fresh" and show
 *      this session regardless of tier.
 *
 * `now` is injectable for testability.
 */
export function shouldShowClaimPrompt(
  user: {
    accountClaimedAt: Date | null;
    firstSessionAt: Date | null;
    claimPromptDismissedCount: number;
    claimPromptLastShownAt: Date | null;
    engagementMilestones: unknown;
  },
  now: Date = new Date(),
): boolean {
  if (user.accountClaimedAt) return false;
  if (!user.firstSessionAt) return false;
  if (now.getTime() - user.firstSessionAt.getTime() < ONE_DAY_MS) return false;

  const milestones = (user.engagementMilestones ?? {}) as Record<string, string>;
  const lastShown = user.claimPromptLastShownAt;

  // Milestone reset: if any milestone occurred after the last time we showed
  // the prompt (or any milestone exists when we've never shown), force a show.
  const milestoneTimes = Object.values(milestones).map((v) => new Date(v).getTime());
  const latestMilestone = milestoneTimes.length ? Math.max(...milestoneTimes) : null;
  if (latestMilestone !== null) {
    if (!lastShown || latestMilestone > lastShown.getTime()) return true;
  }

  const interval = intervalForDismissals(user.claimPromptDismissedCount);
  if (interval === 1) return true;

  // For interval 2/3 we approximate "every Nth session" by gating on time
  // since last shown — at least (interval - 1) days. Cheap and stateless.
  if (!lastShown) return true;
  const daysSinceLastShown = (now.getTime() - lastShown.getTime()) / ONE_DAY_MS;
  return daysSinceLastShown >= interval - 1;
}

export async function recordSessionStart(
  userId: string,
  client: PrismaClient | Prisma.TransactionClient = defaultPrisma,
): Promise<{ shouldShow: boolean }> {
  const now = new Date();
  const user = await client.user.findUnique({
    where: { id: userId },
    select: {
      accountClaimedAt: true,
      firstSessionAt: true,
      claimPromptDismissedCount: true,
      claimPromptLastShownAt: true,
      engagementMilestones: true,
    },
  });
  if (!user) return { shouldShow: false };

  await client.user.update({
    where: { id: userId },
    data: {
      lastSessionAt: now,
      ...(user.firstSessionAt ? {} : { firstSessionAt: now }),
    },
  });

  // Decide using the just-updated firstSessionAt (covers the first-ever session).
  const effectiveFirst = user.firstSessionAt ?? now;
  return {
    shouldShow: shouldShowClaimPrompt({ ...user, firstSessionAt: effectiveFirst }, now),
  };
}

export async function recordClaimPromptShown(
  userId: string,
  client: PrismaClient | Prisma.TransactionClient = defaultPrisma,
): Promise<void> {
  await client.user.update({
    where: { id: userId },
    data: { claimPromptLastShownAt: new Date() },
  });
}

export async function recordClaimPromptDismissed(
  userId: string,
  client: PrismaClient | Prisma.TransactionClient = defaultPrisma,
): Promise<void> {
  await client.user.update({
    where: { id: userId },
    data: {
      claimPromptDismissedCount: { increment: 1 },
      claimPromptLastShownAt: new Date(),
    },
  });
}
