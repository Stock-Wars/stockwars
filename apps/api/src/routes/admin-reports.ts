import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { StockNotFoundError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { requireAdmin, requireAdminRead } from '../middleware/require-admin.js';
import {
  StockAlreadyForceDeletedError,
  forceDeleteStock,
} from '../services/admin-stock-actions.js';
import { deleteComment } from '../services/comments.js';
import { ReportNotFoundError, listReports, resolveReport } from '../services/reports.js';
import { STRIKE_3_BAN_UNTIL, issueStrike } from '../services/strikes.js';

const REPORT_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'DUPLICATE'] as const;
const TARGET_TYPES = ['STOCK', 'COMMENT', 'USER'] as const;
const REPORT_REASONS = [
  'HATE_SPEECH',
  'SEXUAL_CONTENT',
  'TARGETED_HARASSMENT',
  'REAL_PERSON_NONFAMOUS',
  'SPAM',
  'OTHER',
] as const;

const ListQuery = z.object({
  status: z.enum(REPORT_STATUSES).optional(),
  targetType: z.enum(TARGET_TYPES).optional(),
  reason: z.enum(REPORT_REASONS).optional(),
  reporterId: z.string().min(1).max(64).optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/**
 * Resolve body. The optional `action` field lets the admin resolve and
 * apply a follow-up step in one round-trip. Each action variant carries
 * its own payload so the discriminated union narrows cleanly.
 */
const ResolveBody = z.object({
  status: z.enum(['APPROVED', 'REJECTED', 'DUPLICATE']),
  resolution: z.string().max(500).optional().nullable(),
  action: z
    .discriminatedUnion('kind', [
      z.object({ kind: z.literal('none') }),
      z.object({
        kind: z.literal('force_delete_stock'),
        stockId: z.string().min(1).max(64),
        reason: z.string().min(1).max(500),
        settleHolders: z.boolean().default(true),
        refundCreator: z.boolean().default(false),
      }),
      z.object({
        kind: z.literal('delete_comment'),
        stockId: z.string().min(1).max(64),
        commentId: z.string().min(1).max(64),
        reason: z.string().min(1).max(500),
      }),
      z.object({
        kind: z.literal('issue_strike'),
        targetUserId: z.string().min(1).max(64),
        reason: z.string().min(1).max(500),
        evidence: z.string().max(500).optional().nullable(),
      }),
      z.object({
        kind: z.literal('issue_ban'),
        targetUserId: z.string().min(1).max(64),
        reason: z.string().min(1).max(500),
        // 1–365 days, or null/omitted for permanent ban.
        days: z.number().int().min(1).max(365).nullable().optional(),
      }),
    ])
    .optional(),
});

export async function adminReportRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/admin/reports', async (req, reply) => {
    const admin = await requireAdminRead(req, reply);
    if (!admin) return reply;
    const parsed = ListQuery.safeParse(req.query);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_query', issues: parsed.error.flatten() });
      return reply;
    }
    const { reports, nextCursor } = await listReports({
      status: parsed.data.status ?? null,
      targetType: parsed.data.targetType ?? null,
      reason: parsed.data.reason ?? null,
      reporterId: parsed.data.reporterId ?? null,
      cursor: parsed.data.cursor ?? null,
      limit: parsed.data.limit,
    });
    return { reports, nextCursor };
  });

  app.post('/api/admin/reports/:id/resolve', async (req, reply) => {
    const admin = await requireAdmin(req, reply);
    if (!admin) return reply;
    const { id } = req.params as { id: string };
    const parsed = ResolveBody.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
      return reply;
    }

    try {
      const report = await resolveReport({
        reportId: id,
        adminId: admin.id,
        status: parsed.data.status,
        resolution: parsed.data.resolution ?? null,
      });

      // Follow-up action runs AFTER the resolve writes — keeps each
      // surface idempotent on its own. If the action fails, the report
      // is still marked resolved (and the modlog row exists). Admin
      // can re-trigger the action separately. Coupling them in one
      // transaction would force every action service to accept a
      // shared `tx`, which is a wider surface than this rare flow
      // deserves.
      const action = parsed.data.action;
      let actionResult: unknown = null;
      if (action && action.kind !== 'none') {
        if (action.kind === 'force_delete_stock') {
          const r = await forceDeleteStock({
            stockId: action.stockId,
            adminId: admin.id,
            reason: action.reason,
            settleHolders: action.settleHolders,
            refundCreator: action.refundCreator,
          });
          // Stringify BigInts before returning — Fastify's default
          // JSON serializer can't handle bare bigints (500s on the
          // way out even though the action already committed). Same
          // shape as the standalone /api/admin/stocks/:id/force-delete
          // route response so the client can dedupe handlers.
          actionResult = {
            stockId: r.stockId,
            holdersRefunded: r.holdersRefunded,
            totalRefundedCents: r.totalRefundedCents.toString(),
            creatorRefundedCents: r.creatorRefundedCents.toString(),
          };
        } else if (action.kind === 'delete_comment') {
          actionResult = await deleteComment({
            userId: admin.id,
            isAdmin: true,
            stockId: action.stockId,
            commentId: action.commentId,
            modReason: action.reason,
          });
        } else if (action.kind === 'issue_strike') {
          const r = await issueStrike({
            targetUserId: action.targetUserId,
            adminId: admin.id,
            reason: action.reason,
            evidence: action.evidence ?? null,
          });
          // Same BigInt-safe shape the standalone strike endpoint
          // already returns.
          actionResult = {
            strike: {
              id: r.strike.id,
              level: r.strike.level,
              expiresAt: r.strike.expiresAt?.toISOString() ?? null,
              createdAt: r.strike.createdAt.toISOString(),
            },
            activeCount: r.activeCount,
            user: {
              id: r.user.id,
              isBanned: r.user.isBanned,
              activeBanUntil: r.user.activeBanUntil?.toISOString() ?? null,
            },
          };
        } else if (action.kind === 'issue_ban') {
          // Direct ban — skips the three-strike ladder. Used when
          // an admin reviewing a report decides the offense doesn't
          // belong on a warnings track at all (clear spam, doxxing,
          // etc). `days: null` is permanent.
          const target = await prisma.user.findUnique({
            where: { id: action.targetUserId },
            select: { id: true, isAdmin: true, systemAccount: true },
          });
          if (!target || target.systemAccount || target.isAdmin) {
            // Mirror the standalone /ban route's guard — surfacing
            // an `actionResult` with a clear error so the admin sees
            // exactly what blocked the action.
            actionResult = {
              error: target?.isAdmin ? 'cannot_ban_admin' : 'user_not_found',
            };
          } else {
            const banUntil =
              action.days && action.days > 0
                ? new Date(Date.now() + action.days * 24 * 60 * 60 * 1000)
                : STRIKE_3_BAN_UNTIL;
            const updated = await prisma.$transaction(async (tx) => {
              const u = await tx.user.update({
                where: { id: action.targetUserId },
                data: {
                  isBanned: true,
                  activeBanUntil: banUntil,
                  banReason: action.reason,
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
                  targetId: action.targetUserId,
                  reason: action.reason,
                },
              });
              return u;
            });
            actionResult = {
              user: {
                id: updated.id,
                username: updated.username,
                isBanned: updated.isBanned,
                activeBanUntil: updated.activeBanUntil?.toISOString() ?? null,
              },
            };
          }
        }
      }

      return {
        report: {
          id: report.id,
          status: report.status,
          reviewedAt: report.reviewedAt?.toISOString() ?? null,
        },
        actionResult,
      };
    } catch (err) {
      if (err instanceof ReportNotFoundError) {
        reply.code(404).send({ error: 'report_not_found' });
        return reply;
      }
      if (err instanceof StockNotFoundError) {
        reply.code(404).send({ error: 'stock_not_found' });
        return reply;
      }
      if (err instanceof StockAlreadyForceDeletedError) {
        reply.code(409).send({ error: 'stock_already_deleted' });
        return reply;
      }
      throw err;
    }
  });
}
