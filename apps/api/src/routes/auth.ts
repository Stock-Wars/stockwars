import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { clerkEnabled, env } from '../config.js';
import { getClerkClient } from '../lib/clerk.js';
import { generateGuestPassword, generateGuestUsername } from '../lib/codes.js';

const CreateGuestBody = z
  .object({
    referredByCode: z.string().min(4).max(16).optional(),
  })
  .strict();

function shortId(): string {
  return randomBytes(15)
    .toString('base64url')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 20);
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/auth/create-guest', async (req, reply) => {
    if (!clerkEnabled) {
      reply.code(503).send({ error: 'auth_disabled', message: 'Clerk is not configured' });
      return reply;
    }
    const parsed = CreateGuestBody.safeParse(req.body ?? {});
    if (!parsed.success) {
      reply.code(400).send({ error: 'bad_request', issues: parsed.error.issues });
      return reply;
    }

    const clerk = getClerkClient();
    const id = shortId();
    const email = `guest_${id}@${env.GUEST_EMAIL_DOMAIN}`;
    const password = generateGuestPassword();

    type ClerkUser = Awaited<ReturnType<typeof clerk.users.createUser>>;
    let createdUser: ClerkUser | undefined;
    let lastErr: unknown;
    for (const digits of [4, 4, 4, 4, 4, 5, 5, 6] as const) {
      const username = generateGuestUsername(digits);
      try {
        createdUser = await clerk.users.createUser({
          username,
          emailAddress: [email],
          password,
          skipPasswordChecks: false,
          unsafeMetadata: parsed.data.referredByCode
            ? { referredByCode: parsed.data.referredByCode }
            : undefined,
        });
        break;
      } catch (err: unknown) {
        lastErr = err;
        const message = err instanceof Error ? err.message : String(err);
        if (!/username|identifier/i.test(message)) break;
      }
    }
    if (!createdUser) {
      app.log.error({ err: lastErr }, 'guest user creation failed');
      reply.code(500).send({ error: 'guest_creation_failed' });
      return reply;
    }

    // Sign-in tokens are the supported backend → frontend handoff: the client
    // exchanges the ticket via signIn.create({ strategy: 'ticket', ticket }).
    const signInToken = await clerk.signInTokens.createSignInToken({
      userId: createdUser.id,
      expiresInSeconds: 60 * 5,
    });

    return {
      ticket: signInToken.token,
      userId: createdUser.id,
      username: createdUser.username,
    };
  });
}
