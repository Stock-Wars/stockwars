import { DAILY_STREAK_REWARDS_CENTS } from '@stockwars/config';
import { trackEvent } from '../lib/analytics.js';
import { recordEngagement } from '../lib/engagement.js';
import { AlreadyClaimedError, UserNotFoundError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { applyBalanceChange } from './balance.js';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const TWO_DAYS_MS = 48 * 60 * 60 * 1000;
const REWARDS: readonly bigint[] = DAILY_STREAK_REWARDS_CENTS;
const MAX_STREAK = REWARDS.length; // 7

function rewardForDay(streakDay: number): bigint {
  const idx = Math.max(0, Math.min(streakDay, MAX_STREAK) - 1);
  const v = REWARDS[idx];
  if (v === undefined) throw new Error(`Invalid streak day: ${streakDay}`);
  return v;
}

export type ClaimDailyBonusResult = {
  amountCents: bigint;
  streakDays: number;
  nextClaimAt: Date;
  newBalanceCents: bigint;
};

/**
 * Atomic daily streak claim.
 *
 * Streak math:
 *   - never claimed, or last claim > 48h ago → resets to day 1
 *   - last claim 24-48h ago → increments (capped at 7)
 *   - last claim < 24h ago → AlreadyClaimedError
 *
 * Race protection: the UPDATE is gated on `lastDailyClaimAt` matching what we
 * read, so two concurrent calls can't both win — the second sees 0 rows
 * affected and is rejected as already-claimed.
 */
export async function claimDailyBonus(userId: string): Promise<ClaimDailyBonusResult> {
  const now = new Date();

  const result = await prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        lastDailyClaimAt: true,
        streakDays: true,
        isBanned: true,
        banReason: true,
      },
    });
    if (!user) throw new UserNotFoundError(userId);

    const last = user.lastDailyClaimAt;
    const sinceLastMs = last ? now.getTime() - last.getTime() : Number.POSITIVE_INFINITY;

    if (sinceLastMs < ONE_DAY_MS && last) {
      throw new AlreadyClaimedError(new Date(last.getTime() + ONE_DAY_MS));
    }

    const nextStreak =
      !last || sinceLastMs > TWO_DAYS_MS ? 1 : Math.min(user.streakDays + 1, MAX_STREAK);

    // Optimistic update gated on the lastDailyClaimAt we just observed; if a
    // sibling claim landed between read and write, this returns count 0.
    const updated = await tx.user.updateMany({
      where: { id: userId, lastDailyClaimAt: last },
      data: {
        lastDailyClaimAt: now,
        streakDays: nextStreak,
        ...(nextStreak === MAX_STREAK ? { cosmeticUnlockedAt: now } : {}),
      },
    });
    if (updated.count === 0) {
      throw new AlreadyClaimedError(new Date((last ?? now).getTime() + ONE_DAY_MS));
    }

    const reward = rewardForDay(nextStreak);
    const { newBalanceCents } = await applyBalanceChange(
      {
        userId,
        amountCents: reward,
        reason: 'DAILY_BONUS',
        metadata: { streakDays: nextStreak },
      },
      tx,
    );

    await recordEngagement(userId, 'first_daily_claim', tx);

    return {
      amountCents: reward,
      streakDays: nextStreak,
      nextClaimAt: new Date(now.getTime() + ONE_DAY_MS),
      newBalanceCents,
    };
  });

  trackEvent({
    userId,
    event: 'streak_claimed',
    properties: {
      streak_day: result.streakDays,
      reward_cents: result.amountCents,
    },
  });
  return result;
}
