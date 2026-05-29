import type { Prisma } from '@stockwars/db';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { UserNotFoundError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { requireAdmin, requireAdminRead } from '../middleware/require-admin.js';
import { adjustBalance } from '../services/admin-stock-actions.js';
import { notifyRoleChanged } from '../services/notifications.js';
import { STRIKE_3_BAN_UNTIL, issueStrike } from '../services/strikes.js';
import { broadcastNotificationNew } from '../sockets/broadcast.js';

const IssueStrikeBody = z.object({
  reason: z.string().min(1).max(500),
  evidence: z.string().max(500).optional().nullable(),
});

const AdjustBalanceBody = z.object({
  // Signed integer in cents. Strings allowed for big values that
  // overflow Number — the route serializes BigInt back to the response
  // as a string for the same reason.
  amountCents: z.union([z.string().regex(/^-?\d+$/), z.number().int()]).transform((v) => BigInt(v)),
  reason: z.string().min(1).max(500),
});

const IssueBanBody = z.object({
  reason: z.string().min(1).max(500),
  // Optional ban duration in days. Null / omitted = permanent (the
  // STRIKE_3_BAN_UNTIL sentinel). The strike service's level-2 path
  // is a 7-day suspension; this endpoint exists for admins who want
  // to ban directly without first stepping the user through warnings.
  days: z.number().int().min(1).max(365).nullable().optional(),
});

export async function adminStrikeRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/admin/users/:userId/strikes', async (req, reply) => {
    const admin = await requireAdmin(req, reply);
    if (!admin) return reply;
    const { userId } = req.params as { userId: string };
    const parsed = IssueStrikeBody.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
      return reply;
    }
    try {
      const result = await issueStrike({
        targetUserId: userId,
        adminId: admin.id,
        reason: parsed.data.reason,
        evidence: parsed.data.evidence ?? null,
      });
      return {
        strike: {
          id: result.strike.id,
          level: result.strike.level,
          expiresAt: result.strike.expiresAt?.toISOString() ?? null,
          createdAt: result.strike.createdAt.toISOString(),
        },
        activeCount: result.activeCount,
        user: {
          id: result.user.id,
          isBanned: result.user.isBanned,
          activeBanUntil: result.user.activeBanUntil?.toISOString() ?? null,
        },
      };
    } catch (err) {
      if (err instanceof UserNotFoundError) {
        reply.code(404).send({ error: 'user_not_found' });
        return reply;
      }
      throw err;
    }
  });

  // Phase 8: direct ban without going through the strike ladder.
  // Reserved for clear-cut cases (e.g. an actual spammer flagged
  // by 20 reports) — admins still see the three-strike machinery
  // for everything else. Records a ModLog entry; the bell
  // notification is best-effort via the existing strike-issued
  // pipeline at a later turn.
  app.post('/api/admin/users/:userId/ban', async (req, reply) => {
    const admin = await requireAdmin(req, reply);
    if (!admin) return reply;
    const { userId } = req.params as { userId: string };
    const parsed = IssueBanBody.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
      return reply;
    }
    const target = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true, systemAccount: true, isAdmin: true },
    });
    if (!target || target.systemAccount) {
      reply.code(404).send({ error: 'user_not_found' });
      return reply;
    }
    if (target.isAdmin) {
      reply.code(400).send({ error: 'cannot_ban_admin', message: 'Demote the admin first.' });
      return reply;
    }
    const banUntil =
      parsed.data.days && parsed.data.days > 0
        ? new Date(Date.now() + parsed.data.days * 24 * 60 * 60 * 1000)
        : STRIKE_3_BAN_UNTIL;
    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id: userId },
        data: {
          isBanned: true,
          activeBanUntil: banUntil,
          banReason: parsed.data.reason,
        },
        select: {
          id: true,
          username: true,
          isBanned: true,
          activeBanUntil: true,
        },
      });
      await tx.modLog.create({
        data: {
          adminId: admin.id,
          action: 'issue_ban',
          targetId: userId,
          reason: parsed.data.reason,
        },
      });
      return u;
    });
    return {
      user: {
        id: updated.id,
        username: updated.username,
        isBanned: updated.isBanned,
        activeBanUntil: updated.activeBanUntil?.toISOString() ?? null,
      },
    };
  });

  // Phase 8 follow-up: clear an active ban. Symmetric to the POST
  // /ban endpoint above — flips `isBanned` off, drops the active-
  // ban deadline, and wipes the recorded reason. Strike rows stay
  // (lifetime audit trail is preserved); only the write-gate flips.
  // Comment bans have their own controls; we deliberately don't
  // touch `commentBannedUntil` here so an admin lifting a global
  // ban doesn't also accidentally lift a separate comment ban.
  app.post('/api/admin/users/:userId/unban', async (req, reply) => {
    const admin = await requireAdmin(req, reply);
    if (!admin) return reply;
    const { userId } = req.params as { userId: string };
    const target = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, systemAccount: true },
    });
    if (!target || target.systemAccount) {
      reply.code(404).send({ error: 'user_not_found' });
      return reply;
    }
    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id: userId },
        data: { isBanned: false, activeBanUntil: null, banReason: null },
        select: {
          id: true,
          username: true,
          isBanned: true,
          activeBanUntil: true,
        },
      });
      await tx.modLog.create({
        data: {
          adminId: admin.id,
          action: 'unban',
          targetId: userId,
          reason: 'lift ban',
        },
      });
      return u;
    });
    return {
      user: {
        id: updated.id,
        username: updated.username,
        isBanned: updated.isBanned,
        activeBanUntil: updated.activeBanUntil?.toISOString() ?? null,
      },
    };
  });

  app.post('/api/admin/users/:userId/adjust-balance', async (req, reply) => {
    const admin = await requireAdmin(req, reply);
    if (!admin) return reply;
    const { userId } = req.params as { userId: string };
    const parsed = AdjustBalanceBody.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
      return reply;
    }
    try {
      const result = await adjustBalance({
        targetUserId: userId,
        adminId: admin.id,
        adminUsername: admin.username,
        amountCents: parsed.data.amountCents,
        reason: parsed.data.reason,
      });
      // Fire the recipient's bell row over the live socket channel
      // so an open client sees the adjustment immediately. Admin
      // attribution + signed amount are already baked into the
      // notification preview by `notifyBalanceAdjusted`.
      for (const p of result.pendingNotifications) {
        broadcastNotificationNew(p.recipientUserId, p.notification);
      }
      return { balanceCents: result.newBalanceCents.toString() };
    } catch (err) {
      if (err instanceof UserNotFoundError) {
        reply.code(404).send({ error: 'user_not_found' });
        return reply;
      }
      throw err;
    }
  });

  // Phase 6 follow-up: paginated user directory with optional username
  // search. Powers /admin/users (the "every user" surface). System
  // accounts filtered out — they're an internal fixture, not a real
  // user. Banned users included so admins can audit them.
  app.get('/api/admin/users', async (req, reply) => {
    const admin = await requireAdminRead(req, reply);
    if (!admin) return reply;
    const query = req.query as Record<string, string | undefined>;
    const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit ?? '50', 10) || 50));
    const cursor = query.cursor ?? null;
    const search = (query.q ?? '').trim();

    const where: Prisma.UserWhereInput = {
      systemAccount: false,
      ...(search ? { username: { contains: search, mode: 'insensitive' as const } } : {}),
      ...(cursor ? { id: { lt: cursor } } : {}),
    };
    const rows = await prisma.user.findMany({
      where,
      orderBy: { id: 'desc' },
      take: limit + 1,
      select: {
        id: true,
        username: true,
        email: true,
        cashBalance: true,
        isAdmin: true,
        isWatcher: true,
        isBanned: true,
        isDeleted: true,
        activeBanUntil: true,
        strikes: true,
        createdAt: true,
        accountClaimedAt: true,
      },
    });
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? (page[page.length - 1]?.id ?? null) : null;
    return {
      users: page.map((u) => ({
        id: u.id,
        username: u.username,
        email: u.email,
        cashBalanceCents: u.cashBalance.toString(),
        isAdmin: u.isAdmin,
        isWatcher: u.isWatcher,
        isBanned: u.isBanned,
        isDeleted: u.isDeleted,
        activeBanUntil: u.activeBanUntil?.toISOString() ?? null,
        strikes: u.strikes,
        createdAt: u.createdAt.toISOString(),
        accountClaimedAt: u.accountClaimedAt?.toISOString() ?? null,
      })),
      nextCursor,
    };
  });

  // Phase 6 follow-up: rich user detail for the /admin/users/[id]
  // page — balance history (from Transaction), recent trades/comments/
  // likes. Each list capped to 100 to keep the payload bounded; the
  // full audit trail is reachable via the existing per-resource admin
  // endpoints. ModerationReport rows filed AGAINST this user surface
  // here too so admins have one place to review the user's history.
  app.get('/api/admin/users/:userId/detail', async (req, reply) => {
    const admin = await requireAdminRead(req, reply);
    if (!admin) return reply;
    const { userId } = req.params as { userId: string };
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        username: true,
        email: true,
        cashBalance: true,
        isAdmin: true,
        isBanned: true,
        isDeleted: true,
        systemAccount: true,
        activeBanUntil: true,
        commentBannedUntil: true,
        strikes: true,
        createdAt: true,
        accountClaimedAt: true,
        lastSessionAt: true,
        referralCount: true,
        streakDays: true,
      },
    });
    if (!user) {
      reply.code(404).send({ error: 'user_not_found' });
      return reply;
    }

    const [balanceHistory, trades, comments, likes, reportsAgainst] = await Promise.all([
      // Balance history reads from Transaction. Each row already carries
      // balanceAfterCents — perfect for a sparkline without recomputing
      // running sums client-side. Cap to 200 for the chart; older points
      // are reachable by paging if we ever need it.
      prisma.transaction.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: {
          id: true,
          amountCents: true,
          balanceAfterCents: true,
          reason: true,
          createdAt: true,
        },
      }),
      // Recent trades (BUY/SELL only — excludes admin FORCE_LIQUIDATION
      // settlements, which are surfaced via the modlog instead). Joined
      // to the stock for ticker display. We also pull `originalTicker`
      // and `forceDeletedAt` because once a stock is force-deleted the
      // live `ticker` is rewritten to a sentinel like `_DEL_<id>`; the
      // UI prefers the original ticker so the audit row stays
      // human-readable.
      prisma.trade.findMany({
        where: { userId, type: { in: ['BUY', 'SELL'] } },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          type: true,
          shares: true,
          totalCents: true,
          feeCents: true,
          createdAt: true,
          stock: {
            select: {
              id: true,
              ticker: true,
              displayName: true,
              originalTicker: true,
              originalName: true,
              forceDeletedAt: true,
            },
          },
        },
      }),
      // Recent comments. Hide ones whose stock was force-removed —
      // those rows are orphans against a deleted stock and confuse
      // the at-a-glance read of the user's history. Soft-deleted
      // comments themselves still surface (with the deletedAt flag)
      // so admins see the full per-comment history.
      prisma.comment.findMany({
        where: { userId, stock: { forceDeletedAt: null } },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          body: true,
          parentId: true,
          deletedAt: true,
          createdAt: true,
          stock: { select: { id: true, ticker: true } },
        },
      }),
      // Likes — same filter: hide likes against force-removed stocks
      // so the user's likes pill row doesn't show `$_DEL_<id>` chips.
      prisma.stockLike.findMany({
        where: { userId, stock: { forceDeletedAt: null } },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          createdAt: true,
          stock: { select: { id: true, ticker: true, displayName: true } },
        },
      }),
      // Reports filed AGAINST this user — surfaces target-of-harassment
      // history at a glance.
      prisma.moderationReport.findMany({
        where: { targetType: 'USER', targetId: userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          reason: true,
          status: true,
          detail: true,
          createdAt: true,
          reporter: { select: { id: true, username: true } },
        },
      }),
    ]);

    return {
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        cashBalanceCents: user.cashBalance.toString(),
        isAdmin: user.isAdmin,
        isBanned: user.isBanned,
        isDeleted: user.isDeleted,
        systemAccount: user.systemAccount,
        activeBanUntil: user.activeBanUntil?.toISOString() ?? null,
        commentBannedUntil: user.commentBannedUntil?.toISOString() ?? null,
        strikes: user.strikes,
        createdAt: user.createdAt.toISOString(),
        accountClaimedAt: user.accountClaimedAt?.toISOString() ?? null,
        lastSessionAt: user.lastSessionAt?.toISOString() ?? null,
        referralCount: user.referralCount,
        streakDays: user.streakDays,
      },
      // Reverse to oldest-first for chart rendering — balanceAfter is
      // monotonically meaningful in time order.
      balanceHistory: balanceHistory
        .slice()
        .reverse()
        .map((t) => ({
          id: t.id,
          amountCents: t.amountCents.toString(),
          balanceAfterCents: t.balanceAfterCents.toString(),
          reason: t.reason,
          createdAt: t.createdAt.toISOString(),
        })),
      trades: trades.map((t) => ({
        id: t.id,
        type: t.type,
        shares: t.shares.toString(),
        totalCents: t.totalCents.toString(),
        feeCents: t.feeCents.toString(),
        createdAt: t.createdAt.toISOString(),
        stock: {
          id: t.stock.id,
          // Force-deleted stocks have their live `ticker` rewritten
          // to a sentinel; surface BOTH so the UI can prefer the
          // original (human-readable) value.
          ticker: t.stock.ticker,
          displayName: t.stock.displayName,
          originalTicker: t.stock.originalTicker,
          originalName: t.stock.originalName,
          forceDeletedAt: t.stock.forceDeletedAt?.toISOString() ?? null,
        },
      })),
      comments: comments.map((c) => ({
        id: c.id,
        body: c.body,
        parentId: c.parentId,
        deletedAt: c.deletedAt?.toISOString() ?? null,
        createdAt: c.createdAt.toISOString(),
        stock: c.stock,
      })),
      likes: likes.map((l) => ({
        id: l.id,
        createdAt: l.createdAt.toISOString(),
        stock: l.stock,
      })),
      reportsAgainst: reportsAgainst.map((r) => ({
        id: r.id,
        reason: r.reason,
        status: r.status,
        detail: r.detail,
        createdAt: r.createdAt.toISOString(),
        reporter: r.reporter ? { id: r.reporter.id, username: r.reporter.username } : null,
      })),
    };
  });

  // Phase 6 follow-up: change a user's admin role. Only full admins
  // can promote (or demote); the request goes through requireAdmin
  // (write) explicitly. The two role flags (isAdmin, isWatcher) are
  // mutually exclusive in the UI but the column-level constraint is
  // soft — we just zero the other flag whenever we set one.
  //
  // Accepted bodies:
  //   { role: 'ADMIN'   } → isAdmin=true,  isWatcher=false
  //   { role: 'WATCHER' } → isAdmin=false, isWatcher=true
  //   { role: 'NONE'    } → isAdmin=false, isWatcher=false
  app.post('/api/admin/users/:userId/role', async (req, reply) => {
    const admin = await requireAdmin(req, reply);
    if (!admin) return reply;
    const { userId } = req.params as { userId: string };
    const parsed = z.object({ role: z.enum(['ADMIN', 'WATCHER', 'NONE']) }).safeParse(req.body);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
      return reply;
    }
    // Self-demotion guard: an admin cannot strip their OWN admin
    // bit. Otherwise the last admin could lock the org out of admin
    // surfaces in one click. Demoting other admins is fine.
    if (userId === admin.id && parsed.data.role !== 'ADMIN') {
      reply.code(400).send({
        error: 'cannot_demote_self',
        message: "You can't remove your own admin role. Have another admin do it.",
      });
      return reply;
    }
    const target = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, systemAccount: true },
    });
    if (!target) {
      reply.code(404).send({ error: 'user_not_found' });
      return reply;
    }
    if (target.systemAccount) {
      reply.code(400).send({ error: 'cannot_modify_system_account' });
      return reply;
    }
    const isAdmin = parsed.data.role === 'ADMIN';
    const isWatcher = parsed.data.role === 'WATCHER';
    // Wrap the user update + modlog + bell row in a single tx so a
    // failed notification insert rolls back the role change too —
    // and a successful one gets the bell broadcast post-commit.
    const { updated, pendingNotifications } = await prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: userId },
        data: { isAdmin, isWatcher },
        select: { id: true, username: true, isAdmin: true, isWatcher: true },
      });
      await tx.modLog.create({
        data: {
          adminId: admin.id,
          action: 'change_role',
          targetId: userId,
          reason: `set role=${parsed.data.role}`,
        },
      });
      const pending = await notifyRoleChanged(tx, {
        recipientUserId: userId,
        role: parsed.data.role,
        adminUsername: admin.username,
      });
      return { updated, pendingNotifications: pending };
    });
    for (const p of pendingNotifications) {
      broadcastNotificationNew(p.recipientUserId, p.notification);
    }
    return { user: updated };
  });

  // Quick read for the /admin/users/:userId page — current strike list,
  // active count, ban state. Reused by the admin shell so the page can
  // render without composing five different reads.
  app.get('/api/admin/users/:userId/strikes', async (req, reply) => {
    const admin = await requireAdminRead(req, reply);
    if (!admin) return reply;
    const { userId } = req.params as { userId: string };
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        username: true,
        isBanned: true,
        activeBanUntil: true,
        strikes: true,
        commentBannedUntil: true,
      },
    });
    if (!user) {
      reply.code(404).send({ error: 'user_not_found' });
      return reply;
    }
    const strikes = await prisma.userStrike.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return {
      user: {
        id: user.id,
        username: user.username,
        isBanned: user.isBanned,
        activeBanUntil: user.activeBanUntil?.toISOString() ?? null,
        commentBannedUntil: user.commentBannedUntil?.toISOString() ?? null,
        strikes: user.strikes,
      },
      strikes: strikes.map((s) => ({
        id: s.id,
        level: s.level,
        reason: s.reason,
        evidence: s.evidence,
        appliedById: s.appliedById,
        expiresAt: s.expiresAt?.toISOString() ?? null,
        createdAt: s.createdAt.toISOString(),
      })),
    };
  });
}
