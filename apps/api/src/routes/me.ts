import { cashForShares, priceCents } from '@stockwars/config';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../config.js';
import { getClerkClient } from '../lib/clerk.js';
import { isGuestEmail } from '../lib/codes.js';
import { AlreadyClaimedError, UserBannedError, UserNotFoundError } from '../lib/errors.js';
import {
  GUEST_MERGE_COOKIE,
  guestMergeCookieAttributes,
  signGuestMergeMarker,
  verifyGuestMergeMarker,
} from '../lib/guest-merge-cookie.js';
import { prisma } from '../lib/prisma.js';
import { toHoldingDTO, toMeUser, toStockDTO } from '../lib/serialize.js';
import { requireUser } from '../middleware/auth.js';
import { requireNotBanned } from '../middleware/require-not-banned.js';
import { MergeAccountsError, mergeAccounts } from '../services/account-merge.js';
import {
  BlockNotFoundError,
  SelfBlockError,
  blockUser,
  listBlocksByBlocker,
  unblockUser,
} from '../services/blocks.js';
import { syncUserFromClerk } from '../services/provision.js';
import { getMonthlyStockUsage } from '../services/stocks.js';
import { isVip } from '../services/vip.js';

const ConsumeGuestMergeBody = z.object({
  token: z.string().min(8).max(2048),
});
import {
  recordClaimPromptDismissed,
  recordClaimPromptShown,
  recordSessionStart,
} from '../services/session.js';
import { claimDailyBonus } from '../services/streak.js';

export async function meRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/me', async (req) => {
    const user = requireUser(req);
    const [vip, badges] = await Promise.all([
      isVip(user.id),
      prisma.userBadge.findMany({
        where: {
          userId: user.id,
          OR: [{ tier: { not: 'MYTHIC' } }, { revokedAt: null }],
        },
        select: { tier: true },
      }),
    ]);
    const monthlyStocks = await getMonthlyStockUsage(user.id, vip);
    return {
      user: toMeUser(
        user,
        vip,
        badges.map((b) => b.tier),
      ),
      monthlyStocks,
    };
  });

  app.post('/api/me/session-start', async (req, reply) => {
    const user = requireUser(req);
    try {
      const { shouldShow } = await recordSessionStart(user.id);
      if (shouldShow) await recordClaimPromptShown(user.id);
      // findUnique (not findUniqueOrThrow) — a vanished row should
      // surface as a clean 404, not as a Prisma P2025 that bubbles
      // up as 500 and renders "Could not load your account" on the
      // client. The auth middleware already guarantees `req.user`
      // existed at the start of the request; if it's gone now,
      // something cleaned the row mid-request and the user is
      // effectively signed out.
      const fresh = await prisma.user.findUnique({ where: { id: user.id } });
      if (!fresh) {
        reply.code(404).send({ error: 'not_found' });
        return reply;
      }
      return {
        shouldShowClaimPrompt: shouldShow,
        balanceCents: fresh.cashBalance.toString(),
        username: fresh.username,
        streakDays: fresh.streakDays,
      };
    } catch (err) {
      if (err instanceof UserNotFoundError) {
        reply.code(404).send({ error: 'not_found' });
        return reply;
      }
      // Prisma P2025: "Record to update not found." Happens if the
      // user row was deleted between auth-middleware attachment and
      // the recordSessionStart update. Treat as 404 (signed out) so
      // the client can redirect to /, not as a generic 500.
      if (
        err &&
        typeof err === 'object' &&
        'code' in err &&
        (err as { code?: string }).code === 'P2025'
      ) {
        reply.code(404).send({ error: 'not_found' });
        return reply;
      }
      throw err;
    }
  });

  app.post('/api/me/dismiss-claim-prompt', async (req) => {
    const user = requireUser(req);
    await recordClaimPromptDismissed(user.id);
    return { ok: true };
  });

  app.post('/api/me/claim-streak', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    try {
      const result = await claimDailyBonus(user.id);
      return {
        amountCents: result.amountCents.toString(),
        streakDays: result.streakDays,
        nextClaimAt: result.nextClaimAt.toISOString(),
        balanceCents: result.newBalanceCents.toString(),
      };
    } catch (err) {
      if (err instanceof AlreadyClaimedError) {
        reply.code(409).send({ error: 'already_claimed', nextClaimAt: err.nextClaimAt });
        return reply;
      }
      if (err instanceof UserBannedError) {
        reply.code(403).send({ error: 'banned' });
        return reply;
      }
      throw err;
    }
  });

  // Pull current username/email from Clerk into the Postgres row. Frontend
  // calls this after the user adds an email or otherwise mutates their Clerk
  // identity so accountClaimedAt flips without waiting for a webhook.
  app.post('/api/me/sync-from-clerk', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    const updated = await syncUserFromClerk(user);
    const [vip, badges] = await Promise.all([
      isVip(updated.id),
      prisma.userBadge.findMany({
        where: {
          userId: updated.id,
          OR: [{ tier: { not: 'MYTHIC' } }, { revokedAt: null }],
        },
        select: { tier: true },
      }),
    ]);
    const monthlyStocks = await getMonthlyStockUsage(updated.id, vip);
    return {
      user: toMeUser(
        updated,
        vip,
        badges.map((b) => b.tier),
      ),
      monthlyStocks,
    };
  });

  /**
   * Mint a signed token carrying the current guest's Postgres User
   * id so the post-signup auto-merge can find it after the guest
   * signs out and signs up with a real email via Clerk's hosted
   * form.
   *
   * Both a cookie AND a body token are returned. Cookie was the
   * original mechanism, but in the cross-origin dev setup (web on
   * :3000, API on :3001) the api-client uses
   * `credentials: 'omit'` so cookies don't ride along on the next
   * authed fetch — the auth middleware never saw the cookie. Token
   * in the body lets the web client persist it via localStorage and
   * post it back explicitly via `/api/me/consume-guest-merge`,
   * sidestepping CORS + same-site cookie rules entirely. The cookie
   * stays as defense-in-depth for any deployment topology where
   * credentials *do* cross-origin.
   *
   * Guarded: only callable by an active guest (synthetic
   * `guest_<id>@stockwars.app` email). Anonymous users never reach
   * this endpoint because /api/me/* is authed-only.
   */
  app.post('/api/me/mark-pending-guest-merge', async (req, reply) => {
    const user = requireUser(req);
    if (!isGuestEmail(user.email, env.GUEST_EMAIL_DOMAIN)) {
      // Not a guest — refuse to mint, otherwise a claimed user
      // could maliciously seed an auto-merge that would shovel
      // their existing data into someone else's fresh signup.
      reply.code(409).send({ error: 'not_a_guest' });
      return reply;
    }
    const token = signGuestMergeMarker(user.id);
    reply.setCookie(GUEST_MERGE_COOKIE, token, guestMergeCookieAttributes());
    return { ok: true as const, token };
  });

  /**
   * Consume a previously-issued guest-merge token. The web client
   * stores the token in localStorage when the guest hits sign-up,
   * survives the Clerk sign-out + new-account flow, then calls this
   * endpoint authed-as-the-new-user to merge the orphan guest's
   * data onto the new account.
   *
   * Idempotent at two layers:
   *   - The token's HMAC + 30-min expiry stop replay attacks.
   *   - mergeAccounts() short-circuits on the deterministic
   *     externalRef so a second call with the same token is a
   *     no-op return.
   *
   * Errors here are intentionally non-fatal at the protocol level
   * — the caller should clear localStorage on success OR after a
   * single failed attempt, but never crash the user out of their
   * session if the merge can't apply.
   */
  app.post('/api/me/consume-guest-merge', async (req, reply) => {
    const user = requireUser(req);
    const parsed = ConsumeGuestMergeBody.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
      return reply;
    }
    const marker = verifyGuestMergeMarker(parsed.data.token);
    if (!marker) {
      reply.code(400).send({ error: 'invalid_token' });
      return reply;
    }
    if (marker.userId === user.id) {
      // The token points at the same user that's currently authed —
      // this can only happen if the same Clerk session was reused,
      // which is the no-op case (the user wasn't really upgraded).
      reply.clearCookie(GUEST_MERGE_COOKIE, guestMergeCookieAttributes());
      return { ok: true as const, alreadyApplied: true, transferred: null };
    }
    try {
      const result = await mergeAccounts({
        sourceUserId: marker.userId,
        targetUserId: user.id,
      });
      reply.clearCookie(GUEST_MERGE_COOKIE, guestMergeCookieAttributes());
      return { ok: true as const, ...result };
    } catch (err) {
      if (err instanceof MergeAccountsError) {
        // Specific application errors (source already merged, target
        // banned, etc.) get returned as 409 so the client can
        // distinguish from a true server failure and clear its
        // localStorage. mergeAccounts already short-circuits on
        // already-applied via externalRef so this path is rare.
        reply.code(409).send({ error: err.code, message: err.message });
        return reply;
      }
      throw err;
    }
  });

  app.get('/api/me/portfolio', async (req) => {
    const user = requireUser(req);
    const fresh = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { cashBalance: true },
    });
    const holdings = await prisma.holding.findMany({
      where: {
        userId: user.id,
        // Phase 6 follow-up: hide orphan holdings against force-deleted
        // stocks. forceDeleteStock with settleHolders=true wipes the
        // holding row entirely; the explicit filter handles the
        // settleHolders=false case where the row would otherwise
        // surface a `$_DEL_<id>` ticker the user can't act on.
        stock: { forceDeletedAt: null },
      },
      include: { stock: true },
      orderBy: { updatedAt: 'desc' },
    });
    let holdingsValueCents = 0n;
    const items = holdings.map((h) => {
      // Mark-to-market via the bonding curve: what would the user receive
      // (gross of fees) if they sold this entire position right now?
      const marketValue =
        h.shares > 0n && h.stock.sharesOut >= h.shares
          ? cashForShares(h.stock.cashIn, h.stock.sharesOut, h.shares)
          : 0n;
      holdingsValueCents += marketValue;
      // Cost basis is the cumulative cash spent on currently-held shares
      // (totalCashSpentCents already excludes fees). Unrealized P/L is the
      // difference between mark-to-market value and that basis.
      const unrealizedCents = marketValue - h.totalCashSpentCents;
      return {
        holding: toHoldingDTO(h),
        stock: toStockDTO(h.stock),
        marketValueCents: marketValue.toString(),
        unrealizedCents: unrealizedCents.toString(),
        currentPriceCents: priceCents(h.stock.cashIn, h.stock.sharesOut).toString(),
      };
    });
    return {
      cashBalanceCents: fresh.cashBalance.toString(),
      holdingsValueCents: holdingsValueCents.toString(),
      netWorthCents: (fresh.cashBalance + holdingsValueCents).toString(),
      holdings: items,
    };
  });

  /**
   * Phase 2.6 reset Fix 7: soft-delete with anonymization.
   *
   * - Frees the email + username slots so the same person (or anyone else)
   *   can re-register with them. Without this, Postgres unique constraints
   *   on `email` and `username` permanently lock the values out.
   * - Trade history stays in the public record but renders as `@deleted`
   *   via the serializer's tombstone substitution.
   * - Clerk-side delete still happens via the admin SDK so the email
   *   becomes available on Clerk's identity store too.
   */
  app.post('/api/me/delete', async (req) => {
    const user = requireUser(req);

    // Username must stay unique post-rename — suffix with the user id so two
    // deleted users never collide.
    const tombstoneUsername = `deleted_${user.id}`;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        isDeleted: true,
        isBanned: true,
        banReason: 'self-deleted',
        email: null,
        username: tombstoneUsername,
      },
    });

    if (user.clerkId) {
      try {
        await getClerkClient().users.deleteUser(user.clerkId);
      } catch (err) {
        // Already-deleted in Clerk, or Clerk-unreachable. Don't roll back the
        // soft-delete — the user wanted out, and the Postgres row is the
        // source of truth for whether they can transact.
        app.log.error({ err, clerkId: user.clerkId }, 'clerk delete failed');
      }
    }
    return { ok: true };
  });

  // Block / unblock another user. Blocks are symmetric in effect:
  // neither side sees the other's stocks, comments, or profile
  // after a block lands. The blocker is the only one who can lift
  // the block.
  const BlockBody = z.object({
    blockedId: z.string().min(1).max(64),
    reason: z.string().max(280).optional(),
  });
  app.post('/api/me/blocks', async (req, reply) => {
    const user = requireUser(req);
    const parsed = BlockBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.issues });
    }
    try {
      const row = await blockUser({
        blockerId: user.id,
        blockedId: parsed.data.blockedId,
        reason: parsed.data.reason ?? null,
      });
      return { ok: true, id: row.id };
    } catch (err) {
      if (err instanceof SelfBlockError) {
        return reply.code(400).send({ error: 'cannot_block_self' });
      }
      throw err;
    }
  });

  app.delete<{ Params: { blockedId: string } }>('/api/me/blocks/:blockedId', async (req, reply) => {
    const user = requireUser(req);
    try {
      await unblockUser({ blockerId: user.id, blockedId: req.params.blockedId });
      return { ok: true };
    } catch (err) {
      if (err instanceof BlockNotFoundError) {
        return reply.code(404).send({ error: 'not_blocked' });
      }
      throw err;
    }
  });

  app.get('/api/me/blocks', async (req) => {
    const user = requireUser(req);
    const rows = await listBlocksByBlocker(user.id);
    return { blocks: rows };
  });

  // List the moderation reports the viewer has filed — surfaces on
  // Settings → My reports so the user can see the queue state of
  // anything they've flagged without needing admin access.
  app.get('/api/me/reports', async (req) => {
    const user = requireUser(req);
    const rows = await prisma.moderationReport.findMany({
      where: { reporterId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true,
        targetType: true,
        targetId: true,
        reason: true,
        status: true,
        detail: true,
        resolution: true,
        createdAt: true,
        reviewedAt: true,
      },
    });
    return {
      reports: rows.map((r) => ({
        id: r.id,
        targetType: r.targetType,
        targetId: r.targetId,
        reason: r.reason,
        status: r.status,
        detail: r.detail,
        resolution: r.resolution,
        createdAt: r.createdAt.toISOString(),
        reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
      })),
    };
  });
}
