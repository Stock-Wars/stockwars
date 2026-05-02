import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import Fastify from 'fastify';
import { Server as SocketIOServer } from 'socket.io';
import { env } from './config.js';
import { scheduleGuestCleanup } from './jobs/cleanup-guests.js';
import { scheduleEmailDigest } from './jobs/email-digest.js';
import { scheduleTradeWindowCleanup } from './jobs/trade-window-cleanup.js';
import { scheduleWaitlistResendRetry } from './jobs/waitlist-resend-retry.js';
import { scheduleWeeklyReset } from './jobs/weekly-reset.js';
import { registerAuthHook } from './middleware/auth.js';
import { adminRoutes } from './routes/admin.js';
import { authRoutes } from './routes/auth.js';
import { commentRoutes } from './routes/comments.js';
import { discoveryRoutes } from './routes/discovery.js';
import { leaderboardRoutes } from './routes/leaderboards.js';
import { meRoutes } from './routes/me.js';
import { notificationRoutes } from './routes/notifications.js';
import { publicRoutes } from './routes/public.js';
import { referralRoutes } from './routes/referrals.js';
import { shareRoutes } from './routes/shares.js';
import { stockRoutes } from './routes/stocks.js';
import { waitlistRoutes } from './routes/waitlist.js';
import { setIO } from './sockets/io.js';
import { registerNotificationsNamespace } from './sockets/notifications-namespace.js';
import { registerStocksNamespace } from './sockets/stocks-namespace.js';

export async function buildApp() {
  const app = Fastify({
    logger: {
      level: env.NODE_ENV === 'production' ? 'info' : 'debug',
    },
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

  await app.register(authRoutes);
  await app.register(publicRoutes);
  await app.register(meRoutes);
  await app.register(stockRoutes);
  await app.register(commentRoutes);
  await app.register(notificationRoutes);
  await app.register(leaderboardRoutes);
  await app.register(discoveryRoutes);
  await app.register(adminRoutes);
  await app.register(referralRoutes);
  await app.register(shareRoutes);
  await app.register(waitlistRoutes);

  app.get('/health', async () => ({ status: 'ok', timestamp: new Date().toISOString() }));
  app.get('/api/health', async () => ({ status: 'ok', timestamp: new Date().toISOString() }));

  return app;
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

  scheduleGuestCleanup(app.log);
  scheduleEmailDigest(app.log);
  scheduleWeeklyReset(app.log);
  scheduleTradeWindowCleanup(app.log);
  scheduleWaitlistResendRetry(app.log);

  app.log.info(`API listening on http://localhost:${env.API_PORT}`);
}

if (process.argv[1]?.endsWith('server.js') || process.argv[1]?.endsWith('server.ts')) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
