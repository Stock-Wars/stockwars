import type { Prisma, ReportReason, ReportStatus, ReportTargetType } from '@stockwars/db';
import { trackEvent } from '../lib/analytics.js';
import { prisma } from '../lib/prisma.js';

export class ReportDuplicateError extends Error {
  readonly code = 'REPORT_DUPLICATE';
  constructor(readonly existingReportId: string) {
    super(`Report already filed: ${existingReportId}`);
  }
}

export class ReportNotFoundError extends Error {
  readonly code = 'REPORT_NOT_FOUND';
  constructor(readonly reportId: string) {
    super(`Report not found: ${reportId}`);
  }
}

export class ReportTargetMissingError extends Error {
  readonly code = 'REPORT_TARGET_MISSING';
  constructor(
    readonly targetType: ReportTargetType,
    readonly targetId: string,
  ) {
    super(`Report target not found: ${targetType} ${targetId}`);
  }
}

/**
 * Phase 6: stable id for the system user. Hardcoded in the migration's
 * seed step so any auto-generated row referencing it is portable across
 * environments. NOT a magic-string smell — it's a fixture id, treated
 * like any other constant. The systemAccount column is the runtime
 * filter.
 */
export const SYSTEM_USER_ID = 'sw_system_user_0001';

const DETAIL_MAX = 500;
const RESOLUTION_MAX = 500;

export type CreateReportInput = {
  reporterId: string;
  targetType: ReportTargetType;
  targetId: string;
  reason: ReportReason;
  detail?: string | null;
};

/**
 * File a user-initiated report. Idempotent on
 * (reporterId, targetType, targetId) — the same user reporting the same
 * target twice is rejected with REPORT_DUPLICATE so the queue doesn't
 * fill up with multi-clicks. The 50-people-pile-on case is handled by
 * the admin's "mark duplicate" action on individual queue rows.
 *
 * The function validates the target exists before inserting so we can
 * surface a clean 404 instead of a foreign-key violation mid-transaction.
 * (Stocks/comments/users are all soft-cuid'd; a missing row is a real
 * "wrong id" and should fail fast.)
 */
export async function createReport(input: CreateReportInput) {
  const detail = input.detail?.trim() || null;
  if (detail !== null && detail.length > DETAIL_MAX) {
    throw new Error(`Report detail must be ≤ ${DETAIL_MAX} chars`);
  }
  await assertTargetExists(input.targetType, input.targetId);

  const existing = await prisma.moderationReport.findFirst({
    where: {
      reporterId: input.reporterId,
      targetType: input.targetType,
      targetId: input.targetId,
    },
    select: { id: true },
  });
  if (existing) throw new ReportDuplicateError(existing.id);

  const created = await prisma.moderationReport.create({
    data: {
      reporterId: input.reporterId,
      targetType: input.targetType,
      targetId: input.targetId,
      reason: input.reason,
      detail,
    },
  });
  trackEvent({
    userId: input.reporterId,
    event: 'report_filed',
    properties: {
      target_type: input.targetType,
      reason: input.reason,
      report_id: created.id,
    },
  });
  return created;
}

/**
 * Auto-file a SYSTEM-attributed report. Used by the NER soft-flag path
 * inside `createStock`. Must be safe to call inside the create
 * transaction — accepts an optional `tx` so the report row commits or
 * rolls back atomically with the stock row.
 */
export async function createSystemReport(
  args: {
    targetType: ReportTargetType;
    targetId: string;
    reason: ReportReason;
    detail: string;
  },
  tx: Prisma.TransactionClient | typeof prisma = prisma,
) {
  return tx.moderationReport.create({
    data: {
      reporterId: SYSTEM_USER_ID,
      targetType: args.targetType,
      targetId: args.targetId,
      reason: args.reason,
      detail: args.detail.slice(0, DETAIL_MAX),
    },
  });
}

async function assertTargetExists(targetType: ReportTargetType, targetId: string): Promise<void> {
  switch (targetType) {
    case 'STOCK': {
      const found = await prisma.stock.findUnique({
        where: { id: targetId },
        select: { id: true },
      });
      if (!found) throw new ReportTargetMissingError(targetType, targetId);
      return;
    }
    case 'COMMENT': {
      const found = await prisma.comment.findUnique({
        where: { id: targetId },
        select: { id: true },
      });
      if (!found) throw new ReportTargetMissingError(targetType, targetId);
      return;
    }
    case 'USER': {
      const found = await prisma.user.findUnique({
        where: { id: targetId },
        select: { id: true },
      });
      if (!found) throw new ReportTargetMissingError(targetType, targetId);
      return;
    }
  }
}

export type ReportListFilters = {
  status?: ReportStatus | null;
  targetType?: ReportTargetType | null;
  reason?: ReportReason | null;
  reporterId?: string | null;
  limit: number;
  cursor: string | null;
};

export type ReportListItem = {
  id: string;
  reporterId: string;
  reporter: { id: string; username: string } | null;
  targetType: ReportTargetType;
  targetId: string;
  reason: ReportReason;
  status: ReportStatus;
  detail: string | null;
  resolution: string | null;
  reviewedById: string | null;
  reviewedAt: string | null;
  createdAt: string;
  // Denormalized target snapshot so the admin queue can render the
  // actual stock name / comment body without N+1 lookups. Each shape
  // is intentionally small — the full row is a click away on the
  // admin detail page.
  target:
    | {
        kind: 'stock';
        ticker: string;
        displayName: string;
        forceDeletedAt: string | null;
        // Phase 6 follow-up: surfaced so the resolve modal can issue a
        // strike against the creator on STOCK reports.
        creatorId: string;
        creatorUsername: string | null;
      }
    | {
        kind: 'comment';
        body: string;
        deletedAt: string | null;
        stockTicker: string;
        userId: string;
        username: string;
      }
    | { kind: 'user'; username: string; isBanned: boolean }
    | { kind: 'missing' };
};

/**
 * Admin queue list. Cursor-paginated by `id` desc (cuid is monotonic
 * enough for this — strict-time ordering isn't required for a queue).
 * Filters compose AND-style.
 */
export async function listReports(filters: ReportListFilters): Promise<{
  reports: ReportListItem[];
  nextCursor: string | null;
}> {
  const where: Prisma.ModerationReportWhereInput = {};
  if (filters.status) where.status = filters.status;
  if (filters.targetType) where.targetType = filters.targetType;
  if (filters.reason) where.reason = filters.reason;
  if (filters.reporterId) where.reporterId = filters.reporterId;
  if (filters.cursor) where.id = { lt: filters.cursor };

  const rows = await prisma.moderationReport.findMany({
    where,
    orderBy: { id: 'desc' },
    take: filters.limit + 1,
    include: {
      reporter: { select: { id: true, username: true } },
    },
  });
  const hasMore = rows.length > filters.limit;
  const page = hasMore ? rows.slice(0, filters.limit) : rows;
  const nextCursor = hasMore ? (page[page.length - 1]?.id ?? null) : null;

  // Denormalize target payloads in one pass per type so the admin
  // queue doesn't fan out N queries. Three small batched lookups
  // beat per-row joins on a polymorphic target column.
  const stockIds = page.filter((r) => r.targetType === 'STOCK').map((r) => r.targetId);
  const commentIds = page.filter((r) => r.targetType === 'COMMENT').map((r) => r.targetId);
  const userIds = page.filter((r) => r.targetType === 'USER').map((r) => r.targetId);

  const [stocks, comments, users] = await Promise.all([
    stockIds.length > 0
      ? prisma.stock.findMany({
          where: { id: { in: stockIds } },
          select: {
            id: true,
            ticker: true,
            displayName: true,
            // Phase 6 follow-up: pull the original ticker/name too —
            // force-deleted stocks have their live ticker rewritten
            // to a `_DEL_<id>` sentinel, and the report queue should
            // surface the human-readable original so admins reviewing
            // an old report can still recognize the stock.
            originalTicker: true,
            originalName: true,
            forceDeletedAt: true,
            // Phase 6 follow-up: include the creator so the resolve
            // modal can issue a strike against them on STOCK reports
            // without an extra fetch. Username for display, id for
            // the strike-issuance call.
            creatorId: true,
            creator: { select: { username: true } },
          },
        })
      : Promise.resolve([]),
    commentIds.length > 0
      ? prisma.comment.findMany({
          where: { id: { in: commentIds } },
          select: {
            id: true,
            body: true,
            deletedAt: true,
            userId: true,
            stock: { select: { ticker: true } },
            user: { select: { username: true } },
          },
        })
      : Promise.resolve([]),
    userIds.length > 0
      ? prisma.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, username: true, isBanned: true },
        })
      : Promise.resolve([]),
  ]);

  const stockById = new Map(stocks.map((s) => [s.id, s]));
  const commentById = new Map(comments.map((c) => [c.id, c]));
  const userById = new Map(users.map((u) => [u.id, u]));

  const reports = page.map((r): ReportListItem => {
    let target: ReportListItem['target'] = { kind: 'missing' };
    if (r.targetType === 'STOCK') {
      const s = stockById.get(r.targetId);
      if (s) {
        // Substitute original ticker / name server-side so every
        // consumer of the report list (admin queue, resolve modal,
        // report row) sees the human-readable values without each
        // having to know about the rename sentinel.
        const isRemoved = s.forceDeletedAt !== null;
        target = {
          kind: 'stock',
          ticker: isRemoved ? (s.originalTicker ?? s.ticker) : s.ticker,
          displayName: isRemoved ? (s.originalName ?? s.displayName) : s.displayName,
          forceDeletedAt: s.forceDeletedAt ? s.forceDeletedAt.toISOString() : null,
          creatorId: s.creatorId,
          creatorUsername: s.creator?.username ?? null,
        };
      }
    } else if (r.targetType === 'COMMENT') {
      const c = commentById.get(r.targetId);
      if (c) {
        target = {
          kind: 'comment',
          body: c.body,
          deletedAt: c.deletedAt ? c.deletedAt.toISOString() : null,
          stockTicker: c.stock.ticker,
          userId: c.userId,
          username: c.user.username,
        };
      }
    } else if (r.targetType === 'USER') {
      const u = userById.get(r.targetId);
      if (u) {
        target = {
          kind: 'user',
          username: u.username,
          isBanned: u.isBanned,
        };
      }
    }
    return {
      id: r.id,
      reporterId: r.reporterId,
      reporter: r.reporter ? { id: r.reporter.id, username: r.reporter.username } : null,
      targetType: r.targetType,
      targetId: r.targetId,
      reason: r.reason,
      status: r.status,
      detail: r.detail,
      resolution: r.resolution,
      reviewedById: r.reviewedById,
      reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
      target,
    };
  });

  return { reports, nextCursor };
}

export type ResolveReportInput = {
  reportId: string;
  adminId: string;
  status: 'APPROVED' | 'REJECTED' | 'DUPLICATE';
  resolution?: string | null;
};

/**
 * Mark a report resolved. The follow-up action (force-delete stock,
 * delete comment, issue strike) is invoked by the route handler
 * separately so the calling code can compose it with whichever service
 * the action targets — keeping this function focused on the report
 * row's state machine.
 */
export async function resolveReport(input: ResolveReportInput) {
  const resolution = input.resolution?.trim() || null;
  if (resolution !== null && resolution.length > RESOLUTION_MAX) {
    throw new Error(`Resolution must be ≤ ${RESOLUTION_MAX} chars`);
  }
  const report = await prisma.moderationReport.findUnique({ where: { id: input.reportId } });
  if (!report) throw new ReportNotFoundError(input.reportId);

  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.moderationReport.update({
      where: { id: input.reportId },
      data: {
        status: input.status,
        resolution,
        reviewedById: input.adminId,
        reviewedAt: new Date(),
      },
    });
    await tx.modLog.create({
      data: {
        adminId: input.adminId,
        action: 'review_report',
        targetId: input.reportId,
        reason: resolution ?? input.status,
      },
    });
    return u;
  });

  trackEvent({
    userId: input.adminId,
    event: 'report_resolved',
    properties: {
      target_type: report.targetType,
      reason: report.reason,
      resolution_status: input.status,
      time_to_resolve_minutes: Math.round((Date.now() - report.createdAt.getTime()) / (60 * 1000)),
    },
  });
  return updated;
}
