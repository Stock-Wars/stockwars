import type { FastifyInstance } from 'fastify';
import { NoActiveSubscriptionError } from '../lib/errors.js';
import { requireUser } from '../middleware/auth.js';
import {
  cancelMySubscription,
  getMySubscription,
  resumeMySubscription,
} from '../services/subscriptions.js';

/**
 * Phase 7: subscription read + lifecycle endpoints. All authoritative
 * state changes go through Stripe (cancel / resume call the Stripe
 * API); the local mirror is updated by the corresponding webhook event.
 */
export async function subscriptionRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/subscriptions/me', async (req) => {
    const user = requireUser(req);
    const sub = await getMySubscription(user.id);
    return { subscription: sub };
  });

  app.post('/api/subscriptions/cancel', async (req, reply) => {
    const user = requireUser(req);
    try {
      await cancelMySubscription(user.id);
      return reply.send({ ok: true });
    } catch (err) {
      if (err instanceof NoActiveSubscriptionError) {
        return reply.code(404).send({ error: err.code });
      }
      throw err;
    }
  });

  app.post('/api/subscriptions/resume', async (req, reply) => {
    const user = requireUser(req);
    try {
      await resumeMySubscription(user.id);
      return reply.send({ ok: true });
    } catch (err) {
      if (err instanceof NoActiveSubscriptionError) {
        return reply.code(404).send({ error: err.code });
      }
      throw err;
    }
  });
}
