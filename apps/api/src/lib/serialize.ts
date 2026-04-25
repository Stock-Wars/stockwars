import type { User } from '@stockwars/db';
import type { MeUser } from '@stockwars/types';

/**
 * Strip clerkId and other internal fields before returning a user to the client.
 * BigInt cents are serialized as numeric strings so JSON survives them.
 */
export function toMeUser(user: User): MeUser & { cashBalance: string } {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    cashBalance: user.cashBalance.toString() as unknown as MeUser['cashBalance'],
    isAdmin: user.isAdmin,
    hasPurchasedStarterPack: user.hasPurchasedStarterPack,
    referralCode: user.referralCode,
    referralCount: user.referralCount,
    lastDailyClaimAt: user.lastDailyClaimAt,
    streakDays: user.streakDays,
    createdAt: user.createdAt,
    accountClaimedAt: user.accountClaimedAt,
    cosmeticUnlockedAt: user.cosmeticUnlockedAt,
  } as MeUser & { cashBalance: string };
}
