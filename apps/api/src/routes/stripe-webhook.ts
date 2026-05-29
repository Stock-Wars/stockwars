import type { FastifyInstance } from 'fastify';
import rawBody from 'fastify-raw-body';
import { prisma } from '../lib/prisma.js';
import { getStripe } from '../lib/stripe.js';
import { handleStripeEvent } from '../webhooks/stripe-handlers.js';

/**
 * Phase 7: Stripe webhook receiver.
 *
 * Stripe verifies request authenticity via the `Stripe-Signature`
 * header against a per-environment webhook secret. Verification needs
 * the EXACT request body bytes — Fastify's default JSON parser would
 * mutate them, so we register `fastify-raw-body` scoped to this
 * route only.
 *
 * Idempotency: every successful dispatch INSERTs a row into
 * ProcessedWebhookEvent keyed on the Stripe event id. Stripe retries
 * on any non-2xx; without this table a retried checkout webhook would
 * double-grant currency. The check + insert run as separate steps
 * because the per-handler side-effects are themselves transactional —
 * we want the dedup row to land *after* the side-effects commit, not
 * before, so a crash in the handler doesn't leave a sentinel that
 * blocks the retry from running.
 */
export async function stripeWebhookRoutes(app: FastifyInstance): Promise<void> {
  // Register raw body capture, scoped to opt-in routes (this one).
  // `runFirst: true` makes raw capture happen before any content-type
  // parser so we get the unmodified bytes Stripe signed.
  await app.register(rawBody, {
    field: 'rawBody',
    global: false,
    encoding: false,
    runFirst: true,
  });

  app.post('/api/webhooks/stripe', { config: { rawBody: true } }, async (request, reply) => {
    const stripe = getStripe();
    if (!stripe) {
      // No Stripe configured (dev / test). Don't 500 — Stripe never
      // calls us in this case, but if something does (a CI probe,
      // a curious user) we should fail cleanly.
      return reply.code(503).send({ error: 'stripe_not_configured' });
    }

    const sig = request.headers['stripe-signature'];
    if (typeof sig !== 'string' || sig.length === 0) {
      return reply.code(400).send({ error: 'missing_signature' });
    }

    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!webhookSecret) {
      request.log.error('[stripe-webhook] STRIPE_WEBHOOK_SECRET not set — refusing to verify');
      return reply.code(503).send({ error: 'webhook_secret_not_configured' });
    }

    // The plugin attaches the raw bytes as `request.rawBody`. Type
    // assertion (Buffer | string) lines up with the plugin's runtime
    // shape; `encoding: false` above keeps it as Buffer.
    const rawPayload = (request as unknown as { rawBody?: Buffer | string }).rawBody;
    if (!rawPayload) {
      request.log.error('[stripe-webhook] rawBody missing — plugin misconfigured');
      return reply.code(500).send({ error: 'raw_body_missing' });
    }

    let event: import('stripe').Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(rawPayload, sig, webhookSecret);
    } catch (err) {
      request.log.warn({ err }, '[stripe-webhook] signature verification failed');
      return reply.code(400).send({ error: 'invalid_signature' });
    }

    // Idempotency check — early return on duplicate delivery.
    const existing = await prisma.processedWebhookEvent.findUnique({
      where: { stripeEventId: event.id },
    });
    if (existing) {
      return reply.code(200).send({ received: true, duplicate: true });
    }

    try {
      await handleStripeEvent(event, { log: request.log });
    } catch (err) {
      // Don't write the dedup row on handler failure — Stripe will
      // retry, and we want the next attempt to actually run.
      request.log.error(
        { err, eventId: event.id, eventType: event.type },
        '[stripe-webhook] handler failed',
      );
      return reply.code(500).send({ error: 'handler_failed' });
    }

    // Record AFTER successful handling so a crashed handler doesn't
    // leave a sentinel that suppresses Stripe's retry. The unique
    // index on `stripeEventId` guards against a near-simultaneous
    // duplicate winning the race.
    await prisma.processedWebhookEvent
      .create({
        data: { stripeEventId: event.id, eventType: event.type },
      })
      .catch((err: unknown) => {
        // Most likely a P2002 (unique constraint) from a concurrent
        // duplicate — not an error condition. Log + swallow.
        request.log.warn(
          { err, eventId: event.id },
          '[stripe-webhook] dedup insert raced with duplicate',
        );
      });

    return reply.code(200).send({ received: true });
  });
}
