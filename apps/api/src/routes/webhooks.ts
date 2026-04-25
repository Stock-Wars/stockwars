import { STARTING_BALANCE_CENTS } from '@stockwars/config';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { Webhook } from 'svix';
import { env } from '../config.js';
import { generateReferralCode, isGuestEmail } from '../lib/codes.js';
import { prisma } from '../lib/prisma.js';
import { applyBalanceChange } from '../services/balance.js';

type ClerkEmailAddress = { id: string; email_address: string };
type ClerkUserPayload = {
  id: string;
  username: string | null;
  primary_email_address_id: string | null;
  email_addresses: ClerkEmailAddress[];
  unsafe_metadata?: { referredByCode?: string };
};
type ClerkSessionPayload = { user_id: string };
type ClerkEvent =
  | { type: 'user.created'; data: ClerkUserPayload }
  | { type: 'user.updated'; data: ClerkUserPayload }
  | { type: 'user.deleted'; data: { id: string } }
  | { type: 'session.created'; data: ClerkSessionPayload }
  | { type: string; data: unknown };

function primaryEmail(data: ClerkUserPayload): string | null {
  const id = data.primary_email_address_id;
  const match = data.email_addresses.find((e) => e.id === id) ?? data.email_addresses[0];
  return match?.email_address ?? null;
}

async function uniqueReferralCode(): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const code = generateReferralCode();
    const taken = await prisma.user.findUnique({ where: { referralCode: code } });
    if (!taken) return code;
  }
  // Vanishingly unlikely; bump length so the next call definitely succeeds.
  return generateReferralCode(10);
}

export async function webhookRoutes(app: FastifyInstance): Promise<void> {
  // Capture raw bytes for Svix signature verification — Fastify's default JSON
  // parser would otherwise lose the exact body the signature was computed over.
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'string' },
    (_req: FastifyRequest, body: string, done) => {
      try {
        const json = body.length === 0 ? {} : JSON.parse(body);
        (json as { __raw?: string }).__raw = body;
        done(null, json);
      } catch (err) {
        done(err as Error, undefined);
      }
    },
  );

  app.post('/api/webhooks/clerk', async (req, reply) => {
    if (!env.CLERK_WEBHOOK_SECRET) {
      reply.code(503).send({ error: 'webhook_disabled' });
      return reply;
    }

    const headers = req.headers as Record<string, string | undefined>;
    const svixId = headers['svix-id'];
    const svixTimestamp = headers['svix-timestamp'];
    const svixSignature = headers['svix-signature'];
    if (!svixId || !svixTimestamp || !svixSignature) {
      reply.code(400).send({ error: 'missing_svix_headers' });
      return reply;
    }

    const raw = (req.body as { __raw?: string }).__raw ?? JSON.stringify(req.body ?? {});
    const wh = new Webhook(env.CLERK_WEBHOOK_SECRET);
    let event: ClerkEvent;
    try {
      event = wh.verify(raw, {
        'svix-id': svixId,
        'svix-timestamp': svixTimestamp,
        'svix-signature': svixSignature,
      }) as ClerkEvent;
    } catch (err) {
      app.log.warn({ err }, 'svix verification failed');
      reply.code(400).send({ error: 'invalid_signature' });
      return reply;
    }

    await handleEvent(event, app);
    return { ok: true };
  });
}

export async function handleEvent(event: ClerkEvent, app?: FastifyInstance): Promise<void> {
  switch (event.type) {
    case 'user.created':
      await onUserCreated(event.data as ClerkUserPayload);
      break;
    case 'user.updated':
      await onUserUpdated(event.data as ClerkUserPayload);
      break;
    case 'user.deleted':
      await onUserDeleted((event.data as { id: string }).id);
      break;
    case 'session.created':
      await onSessionCreated((event.data as ClerkSessionPayload).user_id);
      break;
    default:
      app?.log.debug({ type: event.type }, 'unhandled clerk event');
  }
}

async function onUserCreated(data: ClerkUserPayload): Promise<void> {
  const email = primaryEmail(data);
  const isGuest = isGuestEmail(email, env.GUEST_EMAIL_DOMAIN);
  const referralCode = await uniqueReferralCode();
  const referredByCode = data.unsafe_metadata?.referredByCode;
  const referrer = referredByCode
    ? await prisma.user.findUnique({ where: { referralCode: referredByCode } })
    : null;

  // Use the externalRef as `clerk:user.created:<id>` so a webhook redelivery
  // doesn't re-credit signup bonus or duplicate the user row.
  const externalRef = `clerk:user.created:${data.id}`;
  const existingTx = await prisma.transaction.findUnique({ where: { externalRef } });
  if (existingTx) return;

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const user = await tx.user.upsert({
      where: { clerkId: data.id },
      update: {},
      create: {
        clerkId: data.id,
        username: data.username ?? `user_${data.id.slice(-8)}`,
        email,
        cashBalance: 0n,
        referralCode,
        referredByUserId: referrer?.id ?? null,
        accountClaimedAt: isGuest ? null : now,
        firstSessionAt: now,
        lastSessionAt: now,
      },
    });

    await applyBalanceChange(
      {
        userId: user.id,
        amountCents: STARTING_BALANCE_CENTS,
        reason: 'SIGNUP_BONUS',
        externalRef,
      },
      tx,
    );
  });
}

async function onUserUpdated(data: ClerkUserPayload): Promise<void> {
  const email = primaryEmail(data);
  const isGuest = isGuestEmail(email, env.GUEST_EMAIL_DOMAIN);
  const user = await prisma.user.findUnique({ where: { clerkId: data.id } });
  if (!user) return;

  const becameClaimed = !user.accountClaimedAt && email && !isGuest;
  await prisma.user.update({
    where: { id: user.id },
    data: {
      username: data.username ?? user.username,
      email: email ?? user.email,
      ...(becameClaimed ? { accountClaimedAt: new Date() } : {}),
    },
  });
}

async function onUserDeleted(clerkId: string): Promise<void> {
  // Soft-delete: keep the row so trade history & FKs stay intact.
  await prisma.user.updateMany({
    where: { clerkId },
    data: { isBanned: true, banReason: 'self-deleted' },
  });
}

async function onSessionCreated(clerkUserId: string): Promise<void> {
  const now = new Date();
  await prisma.user.updateMany({
    where: { clerkId: clerkUserId, firstSessionAt: null },
    data: { firstSessionAt: now },
  });
  await prisma.user.updateMany({ where: { clerkId: clerkUserId }, data: { lastSessionAt: now } });
}
