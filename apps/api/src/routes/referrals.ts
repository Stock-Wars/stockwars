import { REFERRAL_REWARD_CENTS } from '@stockwars/config';
import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma.js';
import { requireUser } from '../middleware/auth.js';

/**
 * Phase 5: referral inspection endpoint. Powers the `/refer` page —
 * shows who used the viewer's link, whether each referred user has
 * completed their first trade (i.e. unlocked the bonus), and the
 * cumulative cents the viewer has earned. Read-only; no mutations
 * happen here.
 *
 * Source of truth: the REFERRAL_BONUS Transaction rows on the
 * viewer's userId. Each one has `externalRef =
 * referral_payer:<referredSourceId>` and is the audit record of a
 * payout. Counting these is the only honest way to derive
 * `paidCount` — the User.referralCount denorm can drift across
 * merges + soft-deletes.
 *
 * Username display follows merge redirects: when the original
 * referred user was a guest who later signed up, we show the
 * claimed account's current username, not the soft-deleted
 * `deleted_<id>` shell. The merge service transfers
 * `referredByUserId` from source to target so new data goes
 * straight to the right row; old data (pre-fix merges) gets
 * resolved by reading `banReason = merged_into:<targetId>`.
 */
export async function referralRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/users/me/referrals', async (req) => {
    const me = requireUser(req);

    // 1. PAID set — every successful payout the viewer has ever
    // received. `externalRef` carries the source userId in the
    // suffix; we extract it to reconstruct the friend list. The
    // metadata captures the username at payout time as a defense
    // against future User-row loss (manual cleanup, hard delete);
    // `referralUsernameFromMetadata` reads it back below.
    const payoutTxs = await prisma.transaction.findMany({
      where: {
        userId: me.id,
        reason: 'REFERRAL_BONUS',
        externalRef: { startsWith: 'referral_payer:' },
      },
      orderBy: { createdAt: 'desc' },
      select: { externalRef: true, createdAt: true, metadata: true },
    });
    const paidSourceIds = payoutTxs
      .map((t) => t.externalRef?.slice('referral_payer:'.length) ?? '')
      .filter(Boolean);
    const paidJoinTime = new Map<string, Date>();
    const paidUsernameAtPayout = new Map<string, string>();
    for (const t of payoutTxs) {
      const id = t.externalRef?.slice('referral_payer:'.length);
      if (!id) continue;
      if (!paidJoinTime.has(id)) paidJoinTime.set(id, t.createdAt);
      const usernameFromMeta = referredUsernameFromMetadata(t.metadata);
      if (usernameFromMeta && !paidUsernameAtPayout.has(id)) {
        paidUsernameAtPayout.set(id, usernameFromMeta);
      }
    }

    // 2. PENDING set — users who clicked the link and signed up but
    // haven't traded yet. They sit in `User.referredByUserId`
    // pointing at me, with no payout transaction yet. Exclude
    // anyone whose source already has a payout (they belong to the
    // PAID set) and any soft-deleted shells (real account is the
    // payout's source).
    const pendingUsers = await prisma.user.findMany({
      where: {
        referredByUserId: me.id,
        isDeleted: false,
        isBanned: false,
        // NOT in the paid set (we'll list those separately, below).
        id: { notIn: paidSourceIds.length > 0 ? paidSourceIds : ['__none__'] },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, username: true, createdAt: true, engagementMilestones: true },
      take: 200,
    });

    // 3. For PAID entries, resolve each source userId to the
    // CURRENT effective user — if the source got merged into a
    // claimed account, walk the redirect and surface the claimed
    // account's live username. We follow at most one hop
    // (`merged_into:`) because merges are not chained — a
    // claimed account can't itself be merged into another one in
    // the current flow.
    const sourceRows = paidSourceIds.length
      ? await prisma.user.findMany({
          where: { id: { in: paidSourceIds } },
          select: { id: true, username: true, banReason: true, isDeleted: true },
        })
      : [];
    const sourceById = new Map(sourceRows.map((u) => [u.id, u] as const));
    const mergedTargetIds = sourceRows
      .map((u) => extractMergedTargetId(u.banReason))
      .filter((id): id is string => id !== null);
    const targetRows = mergedTargetIds.length
      ? await prisma.user.findMany({
          where: { id: { in: mergedTargetIds } },
          select: { id: true, username: true },
        })
      : [];
    const targetById = new Map(targetRows.map((u) => [u.id, u] as const));

    // Last-resort breadcrumb: REFERRAL_PAID notifications carry the
    // referred user's username at payout time in `actorName`. Useful
    // when the source User row has been physically removed from the
    // DB (rare in prod, possible in dev) — older payouts pre-date the
    // metadata snapshot, so this notification table is the only
    // surviving record of the original guest username.
    const paidNotifications = paidSourceIds.length
      ? await prisma.notification.findMany({
          where: {
            userId: me.id,
            kind: 'REFERRAL_PAID',
            actorId: { in: paidSourceIds },
          },
          select: { actorId: true, actorName: true },
        })
      : [];
    const usernameFromNotification = new Map<string, string>();
    for (const n of paidNotifications) {
      if (n.actorId && n.actorName && !usernameFromNotification.has(n.actorId)) {
        usernameFromNotification.set(n.actorId, n.actorName);
      }
    }

    const paidEntries = paidSourceIds.map((sourceId) => {
      const source = sourceById.get(sourceId);
      const targetId = source ? extractMergedTargetId(source.banReason) : null;
      const target = targetId ? targetById.get(targetId) : null;
      // Recovery ladder for the display username:
      //   1. Live claimed-target username (post-merge) — best signal
      //   2. Live source username (unmerged guest still in DB)
      //   3. Snapshot from the payout transaction's metadata
      //   4. actorName from the REFERRAL_PAID notification
      //   5. "deleted" — out of breadcrumbs
      const fallbackUsername =
        paidUsernameAtPayout.get(sourceId) ?? usernameFromNotification.get(sourceId) ?? null;
      const displayUsername = target?.username ?? source?.username ?? fallbackUsername ?? 'deleted';
      // Show the strikethrough/grey treatment only when we genuinely
      // have no live row to surface AND no fallback name — otherwise
      // it reads as "your friend's account died" when really the
      // username we're showing is the historical-but-correct one.
      const hasFallbackName = fallbackUsername !== null;
      const displayIsDeleted = !target && (source?.isDeleted ?? !hasFallbackName);
      const joinedAt = paidJoinTime.get(sourceId) ?? new Date(0);
      return {
        username: displayUsername,
        joinedAt: joinedAt.toISOString(),
        completedFirstTrade: true,
        bonusPaid: true,
        displayIsDeleted,
      };
    });

    const pendingEntries = pendingUsers.map((u) => {
      const milestones = (u.engagementMilestones ?? {}) as Record<string, string>;
      return {
        username: u.username,
        joinedAt: u.createdAt.toISOString(),
        completedFirstTrade: Boolean(milestones.first_trade),
        bonusPaid: false,
        displayIsDeleted: false,
      };
    });

    // Newest-first across both buckets, paid before pending so the
    // list reads as "wins on top".
    const entries = [...paidEntries, ...pendingEntries];

    return {
      code: me.referralCode,
      totalEarnedCents: (REFERRAL_REWARD_CENTS * BigInt(paidEntries.length)).toString(),
      paidCount: paidEntries.length,
      pendingCount: pendingEntries.length,
      entries,
    };
  });
}

/** Parse `merged_into:<userId>` out of a banReason string. Returns
 *  null for any other ban reason or null input. */
function extractMergedTargetId(banReason: string | null): string | null {
  if (!banReason) return null;
  const prefix = 'merged_into:';
  if (!banReason.startsWith(prefix)) return null;
  return banReason.slice(prefix.length);
}

/** Read the username snapshot a REFERRAL_BONUS payout's metadata
 *  carries. Lives off Prisma's `Json` field type, so we have to
 *  defend against both `null` and arbitrary shapes — return null
 *  when the field isn't a plain object with a string `referredUsername`. */
function referredUsernameFromMetadata(meta: unknown): string | null {
  if (!meta || typeof meta !== 'object') return null;
  const value = (meta as { referredUsername?: unknown }).referredUsername;
  return typeof value === 'string' && value.length > 0 ? value : null;
}
