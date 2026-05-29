import type { FastifyReply, FastifyRequest } from 'fastify';
import { requireUser } from './auth.js';

/**
 * Phase 6: time-bounded write block. The strike system uses three levels:
 *   Strike 1 → warning, no ban (`activeBanUntil` stays null)
 *   Strike 2 → 7-day write ban (`activeBanUntil = now + 7d`)
 *   Strike 3 → permanent (`isBanned = true` AND `activeBanUntil = far
 *              future`; the auth middleware short-circuits at 403 first)
 *
 * Mount this on every WRITE endpoint — trades, comments, replies, stock
 * creation, profile updates, anything that mutates state. Read endpoints
 * stay open so banned users can still browse the site (and see their
 * own ban screen).
 *
 * Returns the user when allowed, null when blocked. The caller MUST
 * short-circuit on null — the 403 response is already committed.
 */
export async function requireNotBanned(
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<{ id: string; username: string } | null> {
  const user = requireUser(req);
  // `isBanned` is the hard-lockout flag; auth middleware already 403s on
  // it for every authenticated route. Belt-and-suspenders here for code
  // paths that bypass the auth hook (tests, internal callers).
  if (user.isBanned) {
    reply.code(403).send({
      error: 'banned',
      reason: user.banReason ?? null,
    });
    return null;
  }
  if (user.activeBanUntil && user.activeBanUntil.getTime() > Date.now()) {
    reply.code(403).send({
      error: 'BANNED',
      until: user.activeBanUntil.toISOString(),
      reason: user.banReason ?? null,
    });
    return null;
  }
  return { id: user.id, username: user.username };
}
