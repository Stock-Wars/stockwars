import type { Prisma, PrismaClient } from '@stockwars/db';
import type { EngagementKind } from '@stockwars/types';
import { prisma as defaultPrisma } from './prisma.js';

/**
 * Records the first time a user hits an engagement milestone.
 *
 * Stored as a JSON map { kind: ISO-timestamp } on the User row. Subsequent
 * calls with the same kind are no-ops — the first timestamp is sticky.
 *
 * The session/claim-prompt service consults this field to decide whether to
 * re-show the claim prompt at "every session" cadence after a milestone.
 *
 * Phase 1 only emits 'first_daily_claim' (from claimDailyBonus). Other kinds
 * land as their owning features ship.
 */
export async function recordEngagement(
  userId: string,
  kind: EngagementKind,
  client: PrismaClient | Prisma.TransactionClient = defaultPrisma,
): Promise<void> {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: { engagementMilestones: true },
  });
  if (!user) return;

  const current = (user.engagementMilestones ?? {}) as Record<string, string>;
  if (current[kind]) return;

  const next: Record<string, string> = { ...current, [kind]: new Date().toISOString() };
  await client.user.update({
    where: { id: userId },
    data: { engagementMilestones: next },
  });
}
