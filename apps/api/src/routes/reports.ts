import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../middleware/auth.js';
import { requireNotBanned } from '../middleware/require-not-banned.js';
import {
  ReportDuplicateError,
  ReportTargetMissingError,
  createReport,
} from '../services/reports.js';

const REPORT_REASONS = [
  'HATE_SPEECH',
  'SEXUAL_CONTENT',
  'TARGETED_HARASSMENT',
  'REAL_PERSON_NONFAMOUS',
  'SPAM',
  'OTHER',
] as const;

const TARGET_TYPES = ['STOCK', 'COMMENT', 'USER'] as const;

const CreateReportBody = z.object({
  targetType: z.enum(TARGET_TYPES),
  targetId: z.string().min(1).max(64),
  reason: z.enum(REPORT_REASONS),
  detail: z.string().max(500).optional().nullable(),
});

export async function reportRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/reports', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    const parsed = CreateReportBody.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
      return reply;
    }
    try {
      const report = await createReport({
        reporterId: user.id,
        targetType: parsed.data.targetType,
        targetId: parsed.data.targetId,
        reason: parsed.data.reason,
        detail: parsed.data.detail ?? null,
      });
      reply.code(201);
      return { reportId: report.id };
    } catch (err) {
      if (err instanceof ReportDuplicateError) {
        // 409 + a stable error code so the client can render
        // "you've already reported this" without parsing prose.
        reply.code(409).send({
          error: 'already_reported',
          existingReportId: err.existingReportId,
          message: "You've already reported this.",
        });
        return reply;
      }
      if (err instanceof ReportTargetMissingError) {
        reply.code(404).send({
          error: 'target_not_found',
          targetType: err.targetType,
          targetId: err.targetId,
        });
        return reply;
      }
      throw err;
    }
  });
}
