import { Prisma } from '@prisma/client';
import { STARTING_BALANCE_CENTS } from '@stockwars/config';
import type { User } from '@stockwars/db';
import type { FastifyBaseLogger } from 'fastify';
import { env } from '../config.js';
import { identifyUser, trackEvent } from '../lib/analytics.js';
import { getClerkClient } from '../lib/clerk.js';
import { generateUniqueReferralCode, isGuestEmail } from '../lib/codes.js';
import { prisma } from '../lib/prisma.js';
import { applyBalanceChange } from './balance.js';

/**
 * Lazy user provisioning: ensure a Postgres `User` row exists for the Clerk
 * session, creating or reclaiming as needed.
 *
 * Three branches inside the transaction:
 *
 *   1. **Found by clerkId** → return it (the common steady-state path).
 *   2. **Found by email on a stale row** → reclaim it by reassigning the new
 *      `clerkId`. This handles the "user signed up, deleted, signed up again
 *      with the same email" case. The same Postgres row is reused so trade
 *      history + holdings + balance carry forward, the row is un-soft-deleted
 *      (`isDeleted = false`, `isBanned = false`), and we DO NOT pay the
 *      signup bonus a second time. Without this branch a unique-constraint
 *      violation on the email column would 500 every authenticated request.
 *   3. **Neither** → fresh insert + signup bonus.
 *
 * Idempotency: the SIGNUP_BONUS still uses externalRef
 * `clerk:user.created:<clerkId>`, so concurrent first-touch requests for the
 * same Clerk session converge on a single bonus.
 *
 * Phase 2.6.1 fix: replaces the previous `upsert` that crashed on email
 * collision when an orphaned row from the pre-Phase-2.6 era held the email.
 */
/**
 * Result shape: callers (notably the auth middleware) want to know
 * whether THIS request was the one that materialized the row, vs
 * just looking up an existing one. The flag drives the auto-merge
 * branch — we only attempt a guest-data merge on the first
 * authenticated request post-signup.
 */
export type ProvisionResult = { user: User; justCreated: boolean } | null;

export async function provisionUserFromClerk(
  clerkId: string,
  logger?: FastifyBaseLogger,
): Promise<ProvisionResult> {
  const existing = await prisma.user.findUnique({ where: { clerkId } });
  if (existing) return { user: existing, justCreated: false };

  const clerk = getClerkClient();
  let clerkUser: Awaited<ReturnType<typeof clerk.users.getUser>> | undefined;
  // Bounded retry to absorb Clerk's eventual-consistency window: on a
  // fresh signup, the JWT verifies (the session is real) but
  // `clerk.users.getUser(<id>)` can return 404 for a beat or two
  // before the user record is queryable through the management API.
  // Without the retry, the very first authed request after signup
  // 500s with `provisioning_failed`, the frontend renders "Could
  // not load your account", and a hard refresh fixes it because
  // by then the read API is consistent. ~600ms total wait window;
  // anything longer than that is a real failure.
  const FETCH_DELAYS_MS = [0, 200, 400];
  let lastErr: unknown = null;
  for (const delay of FETCH_DELAYS_MS) {
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    try {
      clerkUser = await clerk.users.getUser(clerkId);
      lastErr = null;
      break;
    } catch (err) {
      lastErr = err;
    }
  }
  if (lastErr || !clerkUser) {
    logger?.warn({ err: lastErr, clerkId }, 'failed to fetch Clerk user for lazy provisioning');
    return null;
  }

  const email =
    clerkUser.primaryEmailAddress?.emailAddress ??
    clerkUser.emailAddresses[0]?.emailAddress ??
    null;
  const desiredUsername = clerkUser.username ?? `user_${clerkId.slice(-8)}`;
  const isGuest = isGuestEmail(email, env.GUEST_EMAIL_DOMAIN);
  const referralCode = await generateUniqueReferralCode(prisma);
  const referredByCode = (clerkUser.unsafeMetadata as { referredByCode?: string } | undefined)
    ?.referredByCode;
  const referrer = referredByCode
    ? await prisma.user.findUnique({ where: { referralCode: referredByCode } })
    : null;

  const externalRef = `clerk:user.created:${clerkId}`;
  const now = new Date();

  // Tracks whether the fresh-insert branch fired. Surfaced through
  // the return value so the auth middleware can decide whether
  // post-provision side effects (auto-merge of orphaned guest data)
  // should run for this request.
  let justCreated = false;
  await prisma.$transaction(async (tx) => {
    // 1. Race-safe re-check inside the transaction.
    const byClerkId = await tx.user.findUnique({ where: { clerkId } });
    if (byClerkId) return;

    // 2. Reclaim a stale row by email if one exists. This is the case that
    // was 500-ing — the same email lived on an old row whose Clerk identity
    // is gone. Reassign clerkId, refresh username (handling collisions), and
    // un-soft-delete. The row keeps its cashBalance, trade history, and
    // referral graph — we explicitly do NOT pay the signup bonus again.
    if (email) {
      const staleByEmail = await tx.user.findUnique({ where: { email } });
      if (staleByEmail) {
        const usernameToWrite = await safeUsernameForRow(tx, desiredUsername, staleByEmail.id);
        await tx.user.update({
          where: { id: staleByEmail.id },
          data: {
            clerkId,
            username: usernameToWrite,
            accountClaimedAt: staleByEmail.accountClaimedAt ?? (isGuest ? null : now),
            firstSessionAt: staleByEmail.firstSessionAt ?? now,
            lastSessionAt: now,
            isDeleted: false,
            isBanned: false,
            banReason: null,
          },
        });
        return;
      }
    }

    // 3. Fresh insert. Username may also collide with an unrelated row
    // (rare — only when Clerk + Postgres independently picked the same
    // suffix), so resolve here too.
    const usernameToWrite = await safeUsernameForRow(tx, desiredUsername, null);
    try {
      await tx.user.create({
        data: {
          clerkId,
          username: usernameToWrite,
          email,
          cashBalance: 0n,
          referralCode,
          referredByUserId: referrer?.id ?? null,
          accountClaimedAt: isGuest ? null : now,
          firstSessionAt: now,
          lastSessionAt: now,
        },
      });
    } catch (err) {
      // Two requests for the same brand-new Clerk session can both
      // pass the byClerkId re-check above (their tx snapshots taken
      // before either commits), then both try the insert. Postgres
      // serializes them — one wins, the other lands here with
      // P2002 on `clerkId`. The winner did the work; we just return
      // and treat this as branch 1 (user already exists). The
      // signup bonus stays single-payer because the winner's
      // applyBalanceChange runs with the externalRef, and a second
      // call with the same externalRef would idempotency-short-
      // circuit anyway.
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002' &&
        (err.meta?.target as string[] | undefined)?.includes('clerkId')
      ) {
        return;
      }
      throw err;
    }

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
    justCreated = true;
  });

  const finalUser = await prisma.user.findUnique({ where: { clerkId } });
  if (!finalUser) return null;

  // Phase 6.5: identify the just-provisioned user so PostHog can fold
  // any prior anonymous events from this browser into the canonical
  // identity. Fires on every provision call (cheap; PostHog dedupes
  // by distinctId), but the `guest_account_created` / `signin_completed`
  // events are gated on `justCreated` so we don't spam them on every
  // authed request.
  identifyUser(finalUser.id, {
    is_guest: isGuest,
    username: finalUser.username,
    ...(finalUser.email ? { email: finalUser.email } : {}),
    signed_up_at: finalUser.firstSessionAt?.toISOString() ?? null,
    referred_by_user_id: finalUser.referredByUserId,
  });
  if (justCreated) {
    trackEvent({
      userId: finalUser.id,
      event: isGuest ? 'guest_account_created' : 'signin_completed',
      properties: {
        referred_by_user_id: finalUser.referredByUserId,
      },
    });
  }
  return { user: finalUser, justCreated };
}

/**
 * Resolve a username that won't collide with another row's username. If the
 * desired username is taken by a different user, suffix it with the row id's
 * tail (or `clerkId` tail when creating fresh — caller passes `ownRowId =
 * null`). Cuids are unique, so the suffix can never collide.
 */
async function safeUsernameForRow(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  desired: string,
  ownRowId: string | null,
): Promise<string> {
  const taken = await tx.user.findUnique({ where: { username: desired } });
  if (!taken || taken.id === ownRowId) return desired;
  // Append a 6-char tail of the row's id (or the desired name if we don't
  // have one yet) to disambiguate. Lowercased to match the existing
  // username convention.
  const suffix = (ownRowId ?? desired).slice(-6).toLowerCase();
  return `${desired}_${suffix}`.toLowerCase();
}

/**
 * Pull current username/email from Clerk and reflect them in the User row.
 * Called by /api/me/sync-from-clerk after a user adds an email or otherwise
 * mutates their Clerk identity client-side.
 *
 * Phase 2.5.4 Fix 1 (kept through the 2.6 reset): usernames are only written
 * when they actually changed AND don't collide with a different Postgres row.
 * Without that guard, a stale Clerk username pulled during sync would 500 with
 * `Unique constraint failed on (username)`. Email + accountClaimedAt remain
 * authoritative.
 */
export async function syncUserFromClerk(user: User): Promise<User> {
  if (!user.clerkId) return user;
  const clerk = getClerkClient();
  const clerkUser = await clerk.users.getUser(user.clerkId);

  const email =
    clerkUser.primaryEmailAddress?.emailAddress ??
    clerkUser.emailAddresses[0]?.emailAddress ??
    null;
  const clerkUsername = clerkUser.username ?? user.username;
  const isGuest = isGuestEmail(email, env.GUEST_EMAIL_DOMAIN);
  const becameClaimed = !user.accountClaimedAt && Boolean(email) && !isGuest;

  let usernameToWrite: string | undefined;
  if (clerkUsername !== user.username) {
    // Only attempt the write if no OTHER user has the username already.
    // Without this guard a Postgres unique-constraint failure here would
    // poison the surrounding finalize transaction.
    const collision = await prisma.user.findUnique({ where: { username: clerkUsername } });
    if (!collision || collision.id === user.id) {
      usernameToWrite = clerkUsername;
    }
  }

  return prisma.user.update({
    where: { id: user.id },
    data: {
      email: email ?? user.email,
      ...(usernameToWrite ? { username: usernameToWrite } : {}),
      ...(becameClaimed ? { accountClaimedAt: new Date() } : {}),
    },
  });
}
