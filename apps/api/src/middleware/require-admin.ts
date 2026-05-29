import type { FastifyReply, FastifyRequest } from 'fastify';
import { requireUser } from './auth.js';

/**
 * Phase 6: gate any admin route. Two flavors:
 *
 *   - `requireAdmin` / `requireAdminWrite` — only full admins
 *     (`isAdmin = true`) pass. Mutating endpoints (POST/PATCH/DELETE)
 *     should use this.
 *   - `requireAdminRead` — full admins OR watchers
 *     (`isAdmin || isWatcher`) pass. Read-only GETs use this so the
 *     watcher role can see every admin surface without being able to
 *     change anything.
 *
 * Reads `req.user.isAdmin` / `isWatcher` (already loaded by
 * `registerAuthHook`) so this is a single boolean check, no extra DB
 * roundtrip per request.
 *
 * Returns the resolved user shape when authorized; null when blocked.
 * The caller MUST short-circuit on null — the 403 response is already
 * committed.
 *
 * Admin promotion is a database-level action (intentionally hard, no
 * self-service UI). Set `User.isAdmin = true` directly via Prisma
 * Studio for the bootstrap admin; subsequent role changes go through
 * `/admin/promotion`.
 */
type AdminContext = { id: string; isAdmin: boolean; isWatcher: boolean; username: string };

export async function requireAdmin(
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<AdminContext | null> {
  const user = requireUser(req);
  if (!user.isAdmin) {
    reply.code(403).send({ error: 'admin_only' });
    return null;
  }
  return { id: user.id, isAdmin: user.isAdmin, isWatcher: user.isWatcher, username: user.username };
}

/** Alias for symmetry with requireAdminRead — same behavior as requireAdmin. */
export const requireAdminWrite = requireAdmin;

export async function requireAdminRead(
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<AdminContext | null> {
  const user = requireUser(req);
  if (!user.isAdmin && !user.isWatcher) {
    reply.code(403).send({ error: 'admin_only' });
    return null;
  }
  return { id: user.id, isAdmin: user.isAdmin, isWatcher: user.isWatcher, username: user.username };
}
