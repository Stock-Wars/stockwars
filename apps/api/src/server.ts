import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import Fastify from 'fastify';
import { Server as SocketIOServer } from 'socket.io';
import { env } from './config.js';
import { scheduleGuestCleanup } from './jobs/cleanup-guests.js';
import { scheduleEmailDigest } from './jobs/email-digest.js';
import { scheduleStrikeExpiration } from './jobs/strike-expiration.js';
import { scheduleTradeWindowCleanup } from './jobs/trade-window-cleanup.js';
import { scheduleVipTenure } from './jobs/vip-tenure.js';
import { scheduleWaitlistResendRetry } from './jobs/waitlist-resend-retry.js';
import { scheduleWeeklyReset } from './jobs/weekly-reset.js';
import { shutdownPostHog } from './lib/posthog.js';
import { assertTestMode } from './lib/stripe-mode.js';
import { registerAuthHook } from './middleware/auth.js';
import { adminReportRoutes } from './routes/admin-reports.js';
import { adminStatsRoutes } from './routes/admin-stats.js';
import { adminStockRoutes } from './routes/admin-stocks.js';
import { adminStrikeRoutes } from './routes/admin-strikes.js';
import { adminRoutes } from './routes/admin.js';
import { authRoutes } from './routes/auth.js';
import { badgeRoutes } from './routes/badges.js';
import { checkoutRoutes } from './routes/checkout.js';
import { clanRoutes } from './routes/clans.js';
import { commentRoutes } from './routes/comments.js';
import { cosmeticsRoutes } from './routes/cosmetics.js';
import { devRoutes } from './routes/dev.js';
import { discoveryRoutes } from './routes/discovery.js';
import { leaderboardRoutes } from './routes/leaderboards.js';
import { meRoutes } from './routes/me.js';
import { notificationRoutes } from './routes/notifications.js';
import { publicRoutes } from './routes/public.js';
import { purchaseRoutes } from './routes/purchases.js';
import { referralRoutes } from './routes/referrals.js';
import { reportRoutes } from './routes/reports.js';
import { shareRoutes } from './routes/shares.js';
import { stockRoutes } from './routes/stocks.js';
import { stripeWebhookRoutes } from './routes/stripe-webhook.js';
import { subscriptionRoutes } from './routes/subscriptions.js';
import { uploadRoutes } from './routes/uploads.js';
import { waitlistRoutes } from './routes/waitlist.js';
import { registerClanChatNamespace } from './sockets/clan-chat-namespace.js';
import { setIO } from './sockets/io.js';
import { registerNotificationsNamespace } from './sockets/notifications-namespace.js';
import { registerStocksNamespace } from './sockets/stocks-namespace.js';

export async function buildApp() {
  // Phase 7: refuse to boot if a sk_live_* Stripe key is configured
  // without the explicit STRIPE_LIVE_MODE_ENABLED=true override. Runs
  // before Fastify is constructed so the process exits with a clear
  // error message rather than coming up half-configured.
  const stripeMode = assertTestMode();
  if (stripeMode.mode === 'unconfigured') {
    // Emitted to stderr because the logger isn't wired yet.
    // eslint-disable-next-line no-console
    console.log('[stripe] no key configured — payment routes will return 503');
  }

  const app = Fastify({
    logger: {
      level: env.NODE_ENV === 'production' ? 'info' : 'debug',
    },
    // 4 MB JSON body limit — image uploads come in as base64 data URLs
    // (~1.4× raw size). The storage helper rejects anything over the
    // 1.5 MB raw limit, so 4 MB JSON gives us a comfortable cushion
    // for the encoding overhead without inviting abuse.
    bodyLimit: 4 * 1024 * 1024,
  });

  await app.register(cors, {
    origin: env.NODE_ENV === 'development' ? [env.APP_URL, 'http://localhost:3000'] : env.APP_URL,
    credentials: true,
  });
  await app.register(cookie);

  // Global error handler: log every 5xx with method + URL + stack so
  // ambient "API 500" reports from the frontend can be traced back to
  // the actual server-side cause without grepping the dev log.
  // Fastify's default handler swallows the stack at info level, which
  // makes post-hoc debugging painful (the recent "session-start
  // returns 500" report had no server-side breadcrumb). Defaults to
  // a generic 500 body in production so we don't leak internals.
  app.setErrorHandler((err, req, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 500) {
      req.log.error(
        { err, method: req.method, url: req.url, userId: req.user?.id ?? null },
        '5xx unhandled in route handler',
      );
    }
    if (reply.sent) return;
    reply.code(status).send({
      error: err.code ?? 'internal_error',
      message: env.NODE_ENV === 'production' ? 'Internal server error' : err.message,
    });
  });

  await registerAuthHook(app);

  // Phase 1 perf investigation: handler-total + auth timing for routes the
  // user flagged as slow. Logged as a structured [handler-perf] line on
  // every response — the trade routes' richer [trade-perf] breakdown is
  // emitted separately inside the service. Correlate the two via tradeId
  // (in trade-perf) and url+timestamp (in handler-perf).
  //
  // We hook `onRequest` to snapshot the wall-clock start (Fastify's
  // request lifecycle gives no easy "true arrival" timestamp on the
  // request itself), then `onResponse` to compute total + emit the log.
  app.addHook('onRequest', async (req) => {
    (req as { _perfStart?: number })._perfStart = performance.now();
  });
  app.addHook('onResponse', async (req, reply) => {
    const url: string = req.routeOptions.url ?? req.url.split('?')[0] ?? req.url;
    if (!shouldPerfLog(url)) return;
    const start = (req as { _perfStart?: number })._perfStart;
    if (start === undefined) return;
    const totalMs = performance.now() - start;
    req.log.info(
      {
        perf: 'handler',
        method: req.method,
        url,
        statusCode: reply.statusCode,
        totalMs: round(totalMs),
        authMs: round(req.perf?.authMs),
      },
      '[handler-perf]',
    );
  });

  await app.register(authRoutes);
  await app.register(publicRoutes);
  await app.register(meRoutes);
  await app.register(stockRoutes);
  await app.register(commentRoutes);
  await app.register(notificationRoutes);
  await app.register(leaderboardRoutes);
  await app.register(discoveryRoutes);
  await app.register(adminRoutes);
  await app.register(adminReportRoutes);
  await app.register(adminStrikeRoutes);
  await app.register(adminStockRoutes);
  await app.register(adminStatsRoutes);
  await app.register(reportRoutes);
  await app.register(referralRoutes);
  await app.register(shareRoutes);
  await app.register(waitlistRoutes);
  await app.register(checkoutRoutes);
  await app.register(subscriptionRoutes);
  await app.register(purchaseRoutes);
  await app.register(cosmeticsRoutes);
  await app.register(badgeRoutes);
  await app.register(uploadRoutes);
  await app.register(clanRoutes);
  // Dev-only routes are inert in production (the module's
  // top-level guard returns before registering any handler).
  await app.register(devRoutes);
  await app.register(stripeWebhookRoutes);

  app.get('/health', async () => ({ status: 'ok', timestamp: new Date().toISOString() }));
  app.get('/api/health', async () => ({ status: 'ok', timestamp: new Date().toISOString() }));

  return app;
}

/**
 * Phase 1 perf investigation: gate the [handler-perf] line to the routes the
 * user flagged as slow (trade hot path + the three slow non-trade pages). The
 * Fastify request URL is the templated route (e.g. /api/stocks/:stockId/buy),
 * not the concrete one — match on prefixes + suffixes for the trade paths.
 */
function shouldPerfLog(url: string): boolean {
  if (url.endsWith('/buy') || url.endsWith('/sell')) return true;
  if (url === '/api/me/portfolio') return true;
  if (url.startsWith('/api/leaderboards/')) return true;
  if (url.startsWith('/api/public/users/')) return true;
  return false;
}

function round(n: number | undefined): number {
  if (n === undefined || Number.isNaN(n)) return 0;
  return Math.round(n * 100) / 100;
}

async function main() {
  const app = await buildApp();

  await app.listen({ port: env.API_PORT, host: '0.0.0.0' });

  const io = new SocketIOServer(app.server, {
    cors: {
      origin: env.NODE_ENV === 'development' ? [env.APP_URL, 'http://localhost:3000'] : env.APP_URL,
      credentials: true,
    },
  });
  setIO(io);
  registerStocksNamespace(io, app.log);
  registerNotificationsNamespace(io, app.log);
  registerClanChatNamespace(io, app.log);

  scheduleGuestCleanup(app.log);
  scheduleEmailDigest(app.log);
  scheduleWeeklyReset(app.log);
  scheduleTradeWindowCleanup(app.log);
  scheduleWaitlistResendRetry(app.log);
  if (env.NODE_ENV !== 'test') scheduleStrikeExpiration(app.log);
  if (env.NODE_ENV !== 'test') scheduleVipTenure(app.log);

  // Flush PostHog before the process exits so events queued in the
  // last 10s batch window aren't dropped on a redeploy. SIGTERM is
  // what Fly.io sends; SIGINT covers local Ctrl-C.
  const onShutdown = (signal: string) => {
    app.log.info({ signal }, 'shutting down');
    void (async () => {
      try {
        await shutdownPostHog();
      } catch (err) {
        app.log.warn({ err }, 'posthog flush on shutdown failed');
      }
      try {
        await app.close();
      } catch (err) {
        app.log.error({ err }, 'fastify close failed');
      }
      process.exit(0);
    })();
  };
  process.once('SIGTERM', () => onShutdown('SIGTERM'));
  process.once('SIGINT', () => onShutdown('SIGINT'));

  app.log.info(`API listening on http://localhost:${env.API_PORT}`);
}

if (process.argv[1]?.endsWith('server.js') || process.argv[1]?.endsWith('server.ts')) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
