import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireUser } from '../middleware/auth.js';
import {
  clearAllNotifications,
  deleteNotification,
  listNotifications,
  markRead,
} from '../services/notifications.js';

const ListQuery = z.object({
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const MarkReadBody = z.object({
  ids: z.union([z.array(z.string().min(1)).max(200), z.literal('all')]),
});

const DigestToggleBody = z.object({ enabled: z.boolean() });

/**
 * All keys are optional so the client can flip one toggle at a time
 * without re-sending the whole prefs object. Server merges the patch
 * onto the existing row.
 */
const NotificationPrefsPatch = z
  .object({
    notificationsEnabled: z.boolean(),
    notifyCommentsOnHeldStock: z.boolean(),
    notifyRepliesToYourComment: z.boolean(),
    notifyReactionsOnYourComment: z.boolean(),
    notifyBuysOfYourStock: z.boolean(),
    notifySellsOfYourStock: z.boolean(),
    notifyLeaderboardAppearances: z.boolean(),
    notifyLikesOnYourStock: z.boolean(),
    notifyReferralPayouts: z.boolean(),
  })
  .partial()
  .refine((obj) => Object.keys(obj).length > 0, { message: 'At least one field required' });

const NOTIFICATION_PREF_FIELDS = {
  notificationsEnabled: true,
  notifyCommentsOnHeldStock: true,
  notifyRepliesToYourComment: true,
  notifyReactionsOnYourComment: true,
  notifyBuysOfYourStock: true,
  notifySellsOfYourStock: true,
  notifyLeaderboardAppearances: true,
  notifyLikesOnYourStock: true,
  notifyReferralPayouts: true,
} as const;

export async function notificationRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/notifications', async (req, reply) => {
    const user = requireUser(req);
    const parsed = ListQuery.safeParse(req.query);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_query', issues: parsed.error.flatten() });
      return reply;
    }
    return listNotifications({
      userId: user.id,
      cursor: parsed.data.cursor ?? null,
      limit: parsed.data.limit,
    });
  });

  app.post('/api/notifications/mark-read', async (req, reply) => {
    const user = requireUser(req);
    const parsed = MarkReadBody.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
      return reply;
    }
    return markRead({ userId: user.id, ids: parsed.data.ids });
  });

  app.delete('/api/notifications/:id', async (req) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    return deleteNotification({ userId: user.id, id });
  });

  app.delete('/api/notifications', async (req) => {
    const user = requireUser(req);
    return clearAllNotifications({ userId: user.id });
  });

  /**
   * PATCH /api/users/me/email-digest — toggle the daily digest.
   * Used by both the settings page and the unsubscribe link in the
   * digest email itself.
   */
  app.patch('/api/users/me/email-digest', async (req, reply) => {
    const user = requireUser(req);
    const parsed = DigestToggleBody.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
      return reply;
    }
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { emailDigestEnabled: parsed.data.enabled },
      select: { emailDigestEnabled: true },
    });
    return { emailDigestEnabled: updated.emailDigestEnabled };
  });

  /**
   * GET /api/users/me/notification-prefs — seed the settings UI with
   * the current values so toggles render in the right state on first
   * paint. Also lets the unsubscribe page show what's currently on.
   */
  app.get('/api/users/me/notification-prefs', async (req) => {
    const user = requireUser(req);
    const row = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: NOTIFICATION_PREF_FIELDS,
    });
    return row;
  });

  /**
   * PATCH /api/users/me/notification-prefs — partial update. Master
   * toggle off effectively mutes all kinds (the notification service
   * checks `notificationsEnabled` first), but the per-kind values
   * persist so flipping master back on restores the granular state.
   */
  app.patch('/api/users/me/notification-prefs', async (req, reply) => {
    const user = requireUser(req);
    const parsed = NotificationPrefsPatch.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
      return reply;
    }
    const row = await prisma.user.update({
      where: { id: user.id },
      data: parsed.data,
      select: NOTIFICATION_PREF_FIELDS,
    });
    return row;
  });
}
