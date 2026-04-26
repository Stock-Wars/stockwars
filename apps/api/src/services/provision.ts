import { STARTING_BALANCE_CENTS } from '@stockwars/config';
import type { User } from '@stockwars/db';
import type { FastifyBaseLogger } from 'fastify';
import { env } from '../config.js';
import { getClerkClient } from '../lib/clerk.js';
import { generateReferralCode, isGuestEmail } from '../lib/codes.js';
import { prisma } from '../lib/prisma.js';
import { applyBalanceChange } from './balance.js';

async function uniqueReferralCode(): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const code = generateReferralCode();
    const taken = await prisma.user.findUnique({ where: { referralCode: code } });
    if (!taken) return code;
  }
  // Vanishingly unlikely; bump length so the next attempt definitely succeeds.
  return generateReferralCode(10);
}

/**
 * Lazy user provisioning: create the Postgres User row the first time we see
 * a Clerk session whose clerkId isn't yet in our DB. Replaces the webhook-
 * driven provisioning we used to do — no public tunnel needed for local dev,
 * no race window between "Clerk created the user" and "webhook landed."
 *
 * Idempotent: concurrent calls for the same clerkId converge on a single row
 * and a single SIGNUP_BONUS Transaction (guarded by externalRef
 * `clerk:user.created:<clerkId>`).
 */
export async function provisionUserFromClerk(
  clerkId: string,
  logger?: FastifyBaseLogger,
): Promise<User | null> {
  const existing = await prisma.user.findUnique({ where: { clerkId } });
  if (existing) return existing;

  const clerk = getClerkClient();
  let clerkUser: Awaited<ReturnType<typeof clerk.users.getUser>>;
  try {
    clerkUser = await clerk.users.getUser(clerkId);
  } catch (err) {
    logger?.warn({ err, clerkId }, 'failed to fetch Clerk user for lazy provisioning');
    return null;
  }

  const email =
    clerkUser.primaryEmailAddress?.emailAddress ??
    clerkUser.emailAddresses[0]?.emailAddress ??
    null;
  const username = clerkUser.username ?? `user_${clerkId.slice(-8)}`;
  const isGuest = isGuestEmail(email, env.GUEST_EMAIL_DOMAIN);
  const referralCode = await uniqueReferralCode();
  const referredByCode = (clerkUser.unsafeMetadata as { referredByCode?: string } | undefined)
    ?.referredByCode;
  const referrer = referredByCode
    ? await prisma.user.findUnique({ where: { referralCode: referredByCode } })
    : null;

  const externalRef = `clerk:user.created:${clerkId}`;
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.user.upsert({
      where: { clerkId },
      update: {},
      create: {
        clerkId,
        username,
        email,
        cashBalance: 0n,
        referralCode,
        referredByUserId: referrer?.id ?? null,
        accountClaimedAt: isGuest ? null : now,
        firstSessionAt: now,
        lastSessionAt: now,
      },
    });

    const created = await tx.user.findUniqueOrThrow({ where: { clerkId } });
    await applyBalanceChange(
      {
        userId: created.id,
        amountCents: STARTING_BALANCE_CENTS,
        reason: 'SIGNUP_BONUS',
        externalRef,
      },
      tx,
    );
  });

  return prisma.user.findUnique({ where: { clerkId } });
}

/**
 * Pull current username/email from Clerk and reflect them in the User row.
 * Called by /api/me/sync-from-clerk after a user adds an email or otherwise
 * mutates their Clerk identity client-side.
 */
export async function syncUserFromClerk(user: User): Promise<User> {
  if (!user.clerkId) return user;
  const clerk = getClerkClient();
  const clerkUser = await clerk.users.getUser(user.clerkId);

  const email =
    clerkUser.primaryEmailAddress?.emailAddress ??
    clerkUser.emailAddresses[0]?.emailAddress ??
    null;
  const username = clerkUser.username ?? user.username;
  const isGuest = isGuestEmail(email, env.GUEST_EMAIL_DOMAIN);
  const becameClaimed = !user.accountClaimedAt && Boolean(email) && !isGuest;

  return prisma.user.update({
    where: { id: user.id },
    data: {
      email: email ?? user.email,
      username,
      ...(becameClaimed ? { accountClaimedAt: new Date() } : {}),
    },
  });
}
