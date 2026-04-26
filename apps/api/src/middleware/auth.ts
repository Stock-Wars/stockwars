import { verifyToken } from '@clerk/backend';
import type { User } from '@stockwars/db';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { clerkEnabled, env } from '../config.js';
import { prisma } from '../lib/prisma.js';
import { provisionUserFromClerk } from '../services/provision.js';

declare module 'fastify' {
  interface FastifyRequest {
    user?: User;
  }
}

// Routes that bypass auth: health checks, the guest-account creation endpoint
// (no session yet by definition), and public profile lookups.
const PUBLIC_ROUTE_PREFIXES = ['/api/health', '/api/auth/', '/api/public/'] as const;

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
    if (!user) {
      // Lazy provisioning: first authenticated request after Clerk sign-up
      // creates the Postgres row + signup bonus (idempotent on externalRef).
      user = await provisionUserFromClerk(clerkUserId, app.log);
      if (!user) {
        reply.code(500).send({ error: 'provisioning_failed' });
        return reply;
      }
    }
    if (user.isBanned) {
      reply.code(403).send({ error: 'banned', reason: user.banReason ?? null });
      return reply;
    }

    req.user = user;
  });
}

export function requireUser(req: FastifyRequest): User {
  if (!req.user) throw new Error('requireUser called on a request without auth — wire the hook');
  return req.user;
}
