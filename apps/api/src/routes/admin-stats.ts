import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma.js';
import { requireAdminRead } from '../middleware/require-admin.js';

const FIVE_MIN_MS = 5 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const SEVEN_DAY_MS = 7 * ONE_DAY_MS;

type StatsCache = {
  expires: number;
  payload: AdminStatsPayload;
};

type AdminStatsPayload = {
  generatedAt: string;
  active5m: number;
  pendingReports: number;
  probationaryUsers: number;
  activeBans: number;
  stocksCreatedToday: number;
  tradesToday: number;
  signupsToday: number;
  signupsThisWeek: number;
  recentEvents: AdminFeedEvent[];
};

export type AdminFeedEvent = {
  id: string;
  kind:
    | 'report_pending'
    | 'report_resolved'
    | 'strike_issued'
    | 'force_delete_stock'
    | 'force_rename_stock'
    | 'adjust_balance';
  at: string;
  /** Free-text summary line for the live feed. */
  summary: string;
};

let cache: StatsCache | null = null;
const CACHE_TTL_MS = 30_000;

function startOfTodayUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * Phase 6: live operational stats. NOT analytics — that's Phase 6.5
 * with PostHog. This panel answers "is anything weird happening RIGHT
 * NOW". Each stat is a single targeted query; the bundle is cached
 * for 30s so the auto-refresh on the admin index doesn't hammer the
 * DB on every poll.
 *
 * "Active 5m" uses User.lastSessionAt which the session-start
 * endpoint already updates — no extra plumbing.
 */
export async function buildAdminStats(): Promise<AdminStatsPayload> {
  const now = new Date();
  const fiveMinAgo = new Date(now.getTime() - FIVE_MIN_MS);
  const todayStart = startOfTodayUtc();
  const weekAgo = new Date(now.getTime() - SEVEN_DAY_MS);

  const [
    active5m,
    pendingReports,
    probationaryUsers,
    activeBans,
    stocksCreatedToday,
    tradesToday,
    signupsToday,
    signupsThisWeek,
    recentReports,
    recentStrikes,
    recentModLog,
  ] = await Promise.all([
    prisma.user.count({
      where: { lastSessionAt: { gte: fiveMinAgo }, systemAccount: false, isBanned: false },
    }),
    prisma.moderationReport.count({ where: { status: 'PENDING' } }),
    // Probation = at least one currently-active strike, not banned. The
    // denorm `User.strikes` is the cache for this; trust it for the
    // operational number — the strike-expiration job re-syncs nightly.
    prisma.user.count({
      where: { strikes: { gt: 0 }, isBanned: false, systemAccount: false },
    }),
    prisma.user.count({
      where: {
        OR: [{ isBanned: true }, { activeBanUntil: { gt: now } }],
        systemAccount: false,
      },
    }),
    prisma.stock.count({
      where: { createdAt: { gte: todayStart }, forceDeletedAt: null },
    }),
    // Exclude FORCE_LIQUIDATION rows — the operational "trades today"
    // number is what users actually traded, not what admin actions
    // settled out.
    prisma.trade.count({
      where: { createdAt: { gte: todayStart }, type: { in: ['BUY', 'SELL'] } },
    }),
    prisma.user.count({
      where: { createdAt: { gte: todayStart }, systemAccount: false },
    }),
    prisma.user.count({
      where: { createdAt: { gte: weekAgo }, systemAccount: false },
    }),
    prisma.moderationReport.findMany({
      where: { status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
      take: 25,
      select: {
        id: true,
        targetType: true,
        targetId: true,
        reason: true,
        createdAt: true,
      },
    }),
    prisma.userStrike.findMany({
      orderBy: { createdAt: 'desc' },
      take: 25,
      select: {
        id: true,
        userId: true,
        level: true,
        createdAt: true,
        user: { select: { username: true } },
      },
    }),
    prisma.modLog.findMany({
      where: {
        action: { in: ['force_delete_stock', 'force_rename_stock', 'adjust_balance'] },
      },
      orderBy: { createdAt: 'desc' },
      take: 25,
      select: { id: true, action: true, targetId: true, reason: true, createdAt: true },
    }),
  ]);

  const events: AdminFeedEvent[] = [];
  for (const r of recentReports) {
    events.push({
      id: `report:${r.id}`,
      kind: 'report_pending',
      at: r.createdAt.toISOString(),
      summary: `${r.targetType.toLowerCase()} report — ${r.reason}`,
    });
  }
  for (const s of recentStrikes) {
    events.push({
      id: `strike:${s.id}`,
      kind: 'strike_issued',
      at: s.createdAt.toISOString(),
      summary: `Strike ${s.level} → @${s.user?.username ?? s.userId}`,
    });
  }
  for (const m of recentModLog) {
    const kind: AdminFeedEvent['kind'] =
      m.action === 'force_delete_stock'
        ? 'force_delete_stock'
        : m.action === 'force_rename_stock'
          ? 'force_rename_stock'
          : 'adjust_balance';
    events.push({
      id: `modlog:${m.id}`,
      kind,
      at: m.createdAt.toISOString(),
      summary: m.reason ? m.reason.slice(0, 120) : m.action,
    });
  }
  events.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));

  return {
    generatedAt: now.toISOString(),
    active5m,
    pendingReports,
    probationaryUsers,
    activeBans,
    stocksCreatedToday,
    tradesToday,
    signupsToday,
    signupsThisWeek,
    recentEvents: events.slice(0, 50),
  };
}

export async function adminStatsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/admin/stats', async (req, reply) => {
    const admin = await requireAdminRead(req, reply);
    if (!admin) return reply;
    const now = Date.now();
    if (cache && cache.expires > now) {
      return cache.payload;
    }
    const payload = await buildAdminStats();
    cache = { expires: now + CACHE_TTL_MS, payload };
    return payload;
  });

  // Phase 6 follow-up: platform-wide economy snapshot for the
  // /admin/economy page. Total cash in user wallets, buy/sell ratio
  // for the day, average stocks per user, and the day's top 10
  // largest absolute-value transactions. All read-only aggregates;
  // cached briefly so back-to-back admin loads don't hammer the DB.
  app.get('/api/admin/economy', async (req, reply) => {
    const admin = await requireAdminRead(req, reply);
    if (!admin) return reply;
    const now = new Date();
    const todayStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );

    const [balanceAgg, userCount, stockCount, buyCount, sellCount, topTransactions] =
      await Promise.all([
        prisma.user.aggregate({
          where: { systemAccount: false },
          _sum: { cashBalance: true },
        }),
        prisma.user.count({ where: { systemAccount: false } }),
        // Live stocks only. Reverted from the lifetime-creation count
        // because moderators were confused seeing 5 stocks here while
        // /admin/stocks shows 1 — both should reflect the same truth.
        // The historical "ever created" number is reachable via
        // /admin/stocks?includeRemoved=true if anyone needs it.
        prisma.stock.count({ where: { forceDeletedAt: null } }),
        prisma.trade.count({
          where: { type: 'BUY', createdAt: { gte: todayStart } },
        }),
        prisma.trade.count({
          where: { type: 'SELL', createdAt: { gte: todayStart } },
        }),
        // Top 10 by absolute amount today. Postgres can't ORDER BY
        // ABS() through Prisma's typed query builder cleanly, so we
        // pull the top of each side (positive credits, negative
        // debits) and merge client-side. 50 each is plenty of headroom
        // to find the top 10 by magnitude.
        prisma.transaction.findMany({
          where: { createdAt: { gte: todayStart } },
          orderBy: [{ amountCents: 'desc' }],
          take: 50,
          include: { user: { select: { id: true, username: true } } },
        }),
      ]);

    const allCandidates = await prisma.transaction.findMany({
      where: { createdAt: { gte: todayStart } },
      orderBy: [{ amountCents: 'asc' }],
      take: 50,
      include: { user: { select: { id: true, username: true } } },
    });
    const merged = [...topTransactions, ...allCandidates];
    const seen = new Set<string>();
    const top10 = merged
      .filter((t) => {
        if (seen.has(t.id)) return false;
        seen.add(t.id);
        return true;
      })
      .sort((a, b) => {
        const av = a.amountCents < 0n ? -a.amountCents : a.amountCents;
        const bv = b.amountCents < 0n ? -b.amountCents : b.amountCents;
        return av < bv ? 1 : av > bv ? -1 : 0;
      })
      .slice(0, 10);

    const totalBalanceCents = balanceAgg._sum.cashBalance ?? 0n;
    const totalTradesToday = buyCount + sellCount;
    const buyRatio = totalTradesToday === 0 ? 0 : buyCount / totalTradesToday;
    // "Stocks per user" — live stock count divided by non-system
    // users. Reflects how dense the active roster is per head, NOT
    // lifetime creation activity. (Lifetime is reachable via
    // /admin/stocks?includeRemoved=true.)
    const stocksCreatedPerUser = userCount === 0 ? 0 : stockCount / userCount;

    return {
      generatedAt: now.toISOString(),
      totalBalanceCents: totalBalanceCents.toString(),
      userCount,
      stockCount,
      tradesToday: totalTradesToday,
      buyCount,
      sellCount,
      buyRatio,
      stocksCreatedPerUser,
      topTransactionsToday: top10.map((t) => ({
        id: t.id,
        userId: t.userId,
        username: t.user.username,
        amountCents: t.amountCents.toString(),
        reason: t.reason,
        createdAt: t.createdAt.toISOString(),
      })),
    };
  });

  // Mod log viewer endpoint — paginated, all admin actions, newest
  // first. Filter set is intentionally minimal; the existing
  // `/api/admin/mod-log` route returns the same data without filters,
  // so we keep this one as the richer Phase-6 viewer.
  app.get('/api/admin/modlog', async (req, reply) => {
    const admin = await requireAdminRead(req, reply);
    if (!admin) return reply;
    const query = req.query as Record<string, string | undefined>;
    const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit ?? '50', 10) || 50));
    const cursor = query.cursor ?? null;
    const action = query.action ?? null;
    const adminId = query.adminId ?? null;

    const rows = await prisma.modLog.findMany({
      where: {
        ...(action ? { action } : {}),
        ...(adminId ? { adminId } : {}),
        ...(cursor ? { id: { lt: cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: limit + 1,
    });
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? (page[page.length - 1]?.id ?? null) : null;
    return {
      rows: page.map((r) => ({
        id: r.id,
        adminId: r.adminId,
        action: r.action,
        targetId: r.targetId,
        reason: r.reason,
        createdAt: r.createdAt.toISOString(),
      })),
      nextCursor,
    };
  });
}
