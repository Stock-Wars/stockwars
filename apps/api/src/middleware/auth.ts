import { verifyToken } from '@clerk/backend';
import type { User } from '@stockwars/db';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { clerkEnabled, env } from '../config.js';
import {
  GUEST_MERGE_COOKIE,
  guestMergeCookieAttributes,
  verifyGuestMergeMarker,
} from '../lib/guest-merge-cookie.js';
import { prisma } from '../lib/prisma.js';
import { MergeAccountsError, mergeAccounts } from '../services/account-merge.js';
import { provisionUserFromClerk } from '../services/provision.js';

declare module 'fastify' {
  interface FastifyRequest {
    user?: User;
    /**
     * Phase 1 perf investigation: per-request timing breadcrumbs. The auth
     * hook records `authMs` (token verify + user lookup + lazy provisioning,
     * if any); an `onResponse` hook in server.ts reads this alongside the
     * total handler duration to emit a single `[handler-perf]` line per
     * authed API request that matches our perf-relevant routes.
     */
    perf?: { authMs?: number };
  }
}

// Routes that bypass auth: health checks, the guest-account creation endpoint
// (no session yet by definition), public profile lookups, the pre-launch
// waitlist (signups happen before any Clerk identity exists), and the
// Stripe webhook (authenticates via Stripe signature, not Clerk session).
const PUBLIC_ROUTE_PREFIXES = [
  '/api/health',
  '/api/auth/',
  '/api/public/',
  '/api/waitlist/',
  '/api/webhooks/',
] as const;

function isPublicRoute(url: string): boolean {
  return PUBLIC_ROUTE_PREFIXES.some((p) => url === p.replace(/\/$/, '') || url.startsWith(p));
}

function extractToken(req: FastifyRequest): string | null {
  const auth = req.headers.authorization;
  if (auth?.startsWith('Bearer ')) return auth.slice('Bearer '.length).trim() || null;
  // Clerk's web SDK puts the JWT in the `__session` cookie.
  const cookies = req.cookies as Record<string, string | undefined> | undefined;
  return cookies?.__session ?? null;
}

export async function registerAuthHook(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', async (req: FastifyRequest, reply: FastifyReply) => {
    const url: string = req.routeOptions.url ?? req.url.split('?')[0] ?? req.url;
    if (!url.startsWith('/api/')) return;
    if (isPublicRoute(url)) return;

    if (!clerkEnabled || !env.CLERK_SECRET_KEY) {
      reply.code(503).send({ error: 'auth_disabled', message: 'Clerk is not configured' });
      return reply;
    }

    // Phase 1 perf investigation: time the auth path (token verify + Postgres
    // user lookup + lazy provisioning when needed). Stashed on req.perf so
    // the onResponse handler-perf log can surface it without re-timing.
    const authStart = performance.now();

    const token = extractToken(req);
    if (!token) {
      reply.code(401).send({ error: 'unauthenticated' });
      return reply;
    }

    let clerkUserId: string;
    try {
      const verified = await verifyToken(token, { secretKey: env.CLERK_SECRET_KEY });
      clerkUserId = verified.sub;
    } catch (_err) {
      reply.code(401).send({ error: 'invalid_token' });
      return reply;
    }

    let user = await prisma.user.findUnique({ where: { clerkId: clerkUserId } });
    let justCreatedThisRequest = false;
    if (!user) {
      // Lazy provisioning: first authenticated request after Clerk sign-up
      // creates the Postgres row + signup bonus (idempotent on externalRef).
      const provisioned = await provisionUserFromClerk(clerkUserId, app.log);
      if (!provisioned) {
        reply.code(500).send({ error: 'provisioning_failed' });
        return reply;
      }
      user = provisioned.user;
      justCreatedThisRequest = provisioned.justCreated;
    }
    // Banned users still get a 403 on every endpoint EXCEPT `/api/me`.
    // Allowing /api/me through gives the web app a way to detect the
    // ban and render the BanOverlay; without this exemption the
    // banned user would just see a stuck loading spinner with no
    // explanation. All other endpoints stay locked.
    const isMeRoute = url === '/api/me' || url === '/api/me/';
    if (user.isBanned && !isMeRoute) {
      reply.code(403).send({ error: 'banned', reason: user.banReason ?? null });
      return reply;
    }

    req.user = user;

    // Auto-merge: if this request just materialized a fresh User row
    // AND a signed `pending guest merge` cookie is present, transfer
    // the orphan guest's data onto this account before the request
    // proceeds. The cookie is set by /api/me/mark-pending-guest-merge
    // right before the guest's Clerk session is signed out, so the
    // user id survives the sign-up boundary.
    //
    // Failure here is logged and silenced — the user just signed up,
    // and refusing to authenticate them because of a merge edge case
    // is worse than dropping the merge. They can be merged manually
    // via /api/admin/merge-accounts later.
    if (justCreatedThisRequest && user) {
      const cookies = req.cookies as Record<string, string | undefined> | undefined;
      const raw = cookies?.[GUEST_MERGE_COOKIE];
      const marker = raw ? verifyGuestMergeMarker(raw) : null;
      if (marker && marker.userId !== user.id) {
        try {
          await mergeAccounts({
            sourceUserId: marker.userId,
            targetUserId: user.id,
          });
          // Refresh the in-memory user — the merge credited a new
          // balance via applyBalanceChange, and downstream handlers
          // see `req.user.cashBalance`. Without this re-read they'd
          // see the pre-merge $10k starting balance for one request.
          const refreshed = await prisma.user.findUnique({ where: { id: user.id } });
          if (refreshed) {
            req.user = refreshed;
          }
        } catch (err) {
          if (err instanceof MergeAccountsError) {
            app.log.warn(
              { err, sourceUserId: marker.userId, targetUserId: user.id },
              'auto-merge skipped',
            );
          } else {
            app.log.error(
              { err, sourceUserId: marker.userId, targetUserId: user.id },
              'auto-merge failed',
            );
          }
        } finally {
          // Always clear the cookie — successful merge or not. Keeping
          // it would either re-trigger an idempotent no-op merge on
          // every subsequent request (wasted DB roundtrip) or, if the
          // cookie pointed at a now-banned source, log a warning each
          // time. The mergeAccounts service is idempotent so even if
          // the cookie survived, no double-credit can happen.
          reply.clearCookie(GUEST_MERGE_COOKIE, guestMergeCookieAttributes());
        }
      }
    }

    req.perf = { authMs: performance.now() - authStart };
  });
}

export function requireUser(req: FastifyRequest): User {
  if (!req.user) throw new Error('requireUser called on a request without auth — wire the hook');
  return req.user;
}
