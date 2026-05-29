import type { Prisma, UserStrike } from '@stockwars/db';
import { trackEvent } from '../lib/analytics.js';
import { UserNotFoundError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { broadcastNotificationNew } from '../sockets/broadcast.js';
import {
  type PendingNotification,
  notifyCommentUnbanned,
  notifyStrikeExpired,
  notifyStrikeIssued,
} from './notifications.js';

/**
 * Phase 6: three-strike escalation. Constants live next to the service
 * so the values + the policy that uses them are co-located.
 *
 *   Strike 1: warning. No ban. Auto-expires in 365d so a year-old
 *             warning stops contributing to the active count.
 *   Strike 2: 7-day write-ban. Auto-expires in 7d.
 *   Strike 3: permanent. expiresAt = NULL. isBanned flips on too.
 *
 * The 365d Strike-1 expiry is deliberate: a year of clean behavior
 * shouldn't carry a probation cloud. The denorm `User.strikes` count
 * follows the same active-window definition, so the strike-expiration
 * job updates it nightly.
 */
export const STRIKE_1_EXPIRY_MS = 365 * 24 * 60 * 60 * 1000;
export const STRIKE_2_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;
/** Far-future sentinel for permanent bans on `User.activeBanUntil`. */
export const STRIKE_3_BAN_UNTIL = new Date(Date.UTC(9999, 11, 31));

export type IssueStrikeInput = {
  targetUserId: string;
  adminId: string;
  reason: string;
  evidence?: string | null;
};

export type IssueStrikeResult = {
  strike: UserStrike;
  level: 1 | 2 | 3;
  activeCount: number;
  user: {
    id: string;
    isBanned: boolean;
    activeBanUntil: Date | null;
  };
};

/**
 * Count the user's currently-active strikes (level >= 1, not expired).
 * The denorm `User.strikes` mirrors this number — useful for the hot
 * path, but this query is the source of truth.
 */
export async function countActiveStrikes(
  tx: Prisma.TransactionClient | typeof prisma,
  userId: string,
): Promise<number> {
  const now = new Date();
  return tx.userStrike.count({
    where: {
      userId,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
  });
}

/**
 * Issue a strike. Level is computed from the existing active count
 * (capped at 3). Atomic: strike row + denorm increment + ban flag
 * update + ModLog entry inside one transaction. Returns enough state
 * (level, activeCount, ban fields) for the route to compose a useful
 * response without a follow-up read.
 *
 * Caller responsibilities AFTER the transaction commits:
 *   1. Send the in-app notification (use the existing
 *      notifications service — no DB write here so the post-commit
 *      broadcast path stays the same as elsewhere).
 *   2. Send the ban email if the user has one. Email is best-effort;
 *      a failed send must not roll the strike back.
 */
export async function issueStrike(input: IssueStrikeInput): Promise<IssueStrikeResult> {
  const reason = input.reason.trim();
  if (reason.length === 0) throw new Error('Strike reason required');
  if (reason.length > 500) throw new Error('Strike reason must be ≤ 500 chars');
  const evidence = input.evidence?.trim() || null;
  if (evidence !== null && evidence.length > 500) {
    throw new Error('Strike evidence must be ≤ 500 chars');
  }

  // Resolve the admin's username outside the tx so the bell preview
  // can attribute the strike. Best-effort — null is fine.
  const adminUsername = await prisma.user
    .findUnique({
      where: { id: input.adminId },
      select: { username: true },
    })
    .then((u) => u?.username ?? null);

  const { result, pendingNotifications } = await prisma.$transaction(async (tx) => {
    const targetUser = await tx.user.findUnique({
      where: { id: input.targetUserId },
      select: { id: true, isBanned: true, activeBanUntil: true, strikes: true },
    });
    if (!targetUser) throw new UserNotFoundError(input.targetUserId);

    const existingActive = await countActiveStrikes(tx, input.targetUserId);
    const nextLevel = Math.min(3, existingActive + 1) as 1 | 2 | 3;

    const now = Date.now();
    let expiresAt: Date | null = null;
    if (nextLevel === 1) expiresAt = new Date(now + STRIKE_1_EXPIRY_MS);
    else if (nextLevel === 2) expiresAt = new Date(now + STRIKE_2_EXPIRY_MS);
    // Level 3 → expiresAt stays null = permanent.

    const strike = await tx.userStrike.create({
      data: {
        userId: input.targetUserId,
        appliedById: input.adminId,
        reason,
        evidence,
        level: nextLevel,
        expiresAt,
      },
    });

    // User mutations: bump denorm count + flip ban fields per level.
    let userPatch: Prisma.UserUpdateInput = {
      strikes: existingActive + 1,
    };
    if (nextLevel === 2) {
      userPatch = {
        ...userPatch,
        activeBanUntil: new Date(now + STRIKE_2_EXPIRY_MS),
      };
    } else if (nextLevel === 3) {
      userPatch = {
        ...userPatch,
        isBanned: true,
        banReason: reason,
        // Set far-future activeBanUntil for defense-in-depth: any code
        // path that goes through requireNotBanned (and bypasses the
        // auth-middleware isBanned check) will still see the user as
        // banned without a second column read.
        activeBanUntil: STRIKE_3_BAN_UNTIL,
      };
    }
    const updatedUser = await tx.user.update({
      where: { id: input.targetUserId },
      data: userPatch,
      select: { id: true, isBanned: true, activeBanUntil: true },
    });

    await tx.modLog.create({
      data: {
        adminId: input.adminId,
        action: 'issue_strike',
        targetId: input.targetUserId,
        reason: `level ${nextLevel}: ${reason}`,
      },
    });

    // Bell row inside the same tx — commits/rolls back with the strike.
    const pendingNotifications: PendingNotification[] = await notifyStrikeIssued(tx, {
      recipientUserId: input.targetUserId,
      level: nextLevel,
      reason,
      expiresAt,
      adminUsername,
    });

    return {
      result: {
        strike,
        level: nextLevel,
        activeCount: existingActive + 1,
        user: updatedUser,
      },
      pendingNotifications,
    };
  });

  // Broadcast post-commit so a separate read connection never sees the
  // bell row before the strike row exists.
  for (const p of pendingNotifications) {
    broadcastNotificationNew(p.recipientUserId, p.notification);
  }

  // Strike + (when level 3) ban analytics. distinct_id is the
  // RECIPIENT — they're the subject of the moderation action. The
  // admin's id is recorded inside the ModLog table instead of here
  // (admin attribution is operational data, not product analytics).
  trackEvent({
    userId: input.targetUserId,
    event: 'strike_issued',
    properties: {
      strike_level: result.level,
      // Sanitized — pass the level, not the free-text admin reason
      // (which can contain PII, usernames, etc.).
      reason_category: `strike_level_${result.level}`,
    },
  });
  if (result.level === 2) {
    trackEvent({
      userId: input.targetUserId,
      event: 'user_banned',
      properties: { ban_type: '7_day' },
    });
  } else if (result.level === 3) {
    trackEvent({
      userId: input.targetUserId,
      event: 'user_banned',
      properties: { ban_type: 'permanent' },
    });
  }
  return result;
}

/**
 * Daily job entry-point. Walks every user whose Level-2 ban window has
 * passed and clears `activeBanUntil` to null. Idempotent — if the job
 * runs twice on the same day, the second run finds zero candidates.
 *
 * Strike-1 rows that age out of the 365-day active window don't need
 * any user-row mutation here; they fall out of the active count
 * automatically because `countActiveStrikes` filters by
 * `expiresAt > now`. We DO recompute the denorm `User.strikes` for
 * users whose count just dropped, so the read-only display stays
 * consistent.
 */
export async function runStrikeExpiration(): Promise<{
  unbanned: number;
  denormResynced: number;
}> {
  const now = new Date();

  // Step 1: clear Level-2 bans whose window has passed. Level-3 has
  // activeBanUntil pinned far in the future, so it never matches.
  // Predicate also excludes nulls.
  const expiredBanUsers = await prisma.user.findMany({
    where: {
      activeBanUntil: { not: null, lte: now },
      isBanned: false, // Level 3 is isBanned=true → keep activeBanUntil pinned.
    },
    select: { id: true },
  });
  let unbanned = 0;
  const pendingExpiryNotifications: PendingNotification[] = [];
  for (const u of expiredBanUsers) {
    // Update + bell-row in one transaction so a separate read
    // connection never sees the cleared activeBanUntil without the
    // accompanying STRIKE_EXPIRED row (would surface as "the ban
    // lifted but I never got told").
    const pending = await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: u.id },
        data: { activeBanUntil: null },
      });
      return notifyStrikeExpired(tx, { recipientUserId: u.id });
    });
    pendingExpiryNotifications.push(...pending);
    unbanned += 1;
  }
  for (const p of pendingExpiryNotifications) {
    broadcastNotificationNew(p.recipientUserId, p.notification);
  }

  // Phase 6.6: also clear expired commentBannedUntil + fire the
  // matching bell row. The comments service already treats an
  // expired timestamp as "unbanned" implicitly; this job's job is
  // to (a) zero the column so admin tools don't show stale state,
  // and (b) leave the user a bell row so they know they're free
  // even if they weren't online when the timer crossed midnight.
  const expiredCommentBans = await prisma.user.findMany({
    where: { commentBannedUntil: { not: null, lte: now } },
    select: { id: true },
  });
  const pendingCommentNotifications: PendingNotification[] = [];
  for (const u of expiredCommentBans) {
    const pending = await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: u.id },
        data: { commentBannedUntil: null },
      });
      return notifyCommentUnbanned(tx, {
        recipientUserId: u.id,
        viaAdmin: false,
        adminUsername: null,
      });
    });
    pendingCommentNotifications.push(...pending);
  }
  for (const p of pendingCommentNotifications) {
    broadcastNotificationNew(p.recipientUserId, p.notification);
  }

  // Step 2: any user whose denorm `strikes` count exceeds their actual
  // active count — re-sync. We don't re-sync everyone; just users with
  // either a Level-2 ban that just expired (potential drop) OR users
  // with at least one strike whose expiresAt is in the past. Cheap to
  // recompute per-user; never more than the strike-issuing population.
  const candidates = await prisma.user.findMany({
    where: {
      strikes: { gt: 0 },
      userStrikes: {
        some: { expiresAt: { not: null, lte: now } },
      },
    },
    select: { id: true, strikes: true },
  });
  let denormResynced = 0;
  for (const c of candidates) {
    const active = await countActiveStrikes(prisma, c.id);
    if (active !== c.strikes) {
      await prisma.user.update({
        where: { id: c.id },
        data: { strikes: active },
      });
      denormResynced += 1;
    }
  }

  return { unbanned, denormResynced };
}
