import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  getWaitlistStatus,
  resendWelcomeForEmail,
  signupForWaitlist,
} from '../services/waitlist.js';

/**
 * Waitlist endpoints. All under `/api/waitlist/` so they're picked
 * up by the public-route allowlist in the auth hook (no Clerk session
 * exists yet for someone signing up to the waitlist).
 *
 * Rate limiting: scoped per-route via @fastify/rate-limit so the
 * signup endpoint's 5/min/IP cap doesn't slow down legitimate
 * status-check polling on the success page.
 */

const SignupBody = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    // Optional referrer code. We accept it case-insensitively, but
    // the lowercase-only check happens in the service to keep one
    // canonical regex.
    referredByCode: z.string().min(4).max(16).optional(),
  })
  .strict();

const StatusQuery = z.object({
  code: z.string().min(4).max(16),
});

const ResendBody = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
  })
  .strict();

function pickIp(req: { ip?: string; headers: Record<string, string | string[] | undefined> }):
  | string
  | null {
  // Fastify already populates req.ip honoring trustProxy; the
  // forwarded-for fallback is here for environments where trustProxy
  // isn't configured. Both produce "first proxy hop", which is what
  // we want for rate limiting + abuse hashing.
  if (req.ip) return req.ip;
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string') return fwd.split(',')[0]?.trim() ?? null;
  if (Array.isArray(fwd)) return fwd[0]?.split(',')[0]?.trim() ?? null;
  return null;
}

export async function waitlistRoutes(app: FastifyInstance): Promise<void> {
  // Register the rate-limit plugin once at the route-scope. Default
  // global limit is permissive; per-route configs tighten it where
  // it actually matters.
  await app.register(rateLimit, {
    global: false,
  });

  app.post(
    '/api/waitlist/signup',
    {
      config: {
        rateLimit: {
          max: 5,
          timeWindow: '1 minute',
        },
      },
    },
    async (req, reply) => {
      const parsed = SignupBody.safeParse(req.body ?? {});
      if (!parsed.success) {
        reply.code(400).send({ error: 'bad_request', issues: parsed.error.issues });
        return reply;
      }
      const { email, referredByCode } = parsed.data;
      const ip = pickIp(req);
      const userAgent = (req.headers['user-agent'] ?? '').toString().slice(0, 512) || null;

      const result = await signupForWaitlist(
        {
          email,
          referredByCode: referredByCode ?? null,
          ip,
          userAgent,
        },
        req.log,
      );
      return result;
    },
  );

  app.get('/api/waitlist/status', async (req, reply) => {
    const parsed = StatusQuery.safeParse(req.query);
    if (!parsed.success) {
      reply.code(400).send({ error: 'bad_request', issues: parsed.error.issues });
      return reply;
    }
    const status = await getWaitlistStatus(parsed.data.code);
    if (!status) {
      reply.code(404).send({ error: 'not_found' });
      return reply;
    }
    return status;
  });

  app.post(
    '/api/waitlist/resend',
    {
      config: {
        // 1 send per email per 5 minutes is enforced by IP here.
        // The proper per-email limiter would need a small KV; the IP
        // cap is the cheap-and-effective version for v1.
        rateLimit: {
          max: 1,
          timeWindow: '5 minutes',
        },
      },
    },
    async (req, reply) => {
      const parsed = ResendBody.safeParse(req.body ?? {});
      if (!parsed.success) {
        reply.code(400).send({ error: 'bad_request', issues: parsed.error.issues });
        return reply;
      }
      const result = await resendWelcomeForEmail(parsed.data.email, req.log);
      if ('error' in result) {
        // Don't leak whether the email is on the waitlist — return
        // ok regardless so a brute-forcer can't enumerate signups
        // by polling this endpoint.
        return { ok: true as const };
      }
      return result;
    },
  );
}
