import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import Fastify from 'fastify';
import { Server as SocketIOServer } from 'socket.io';
import { env } from './config.js';
import { scheduleGuestCleanup } from './jobs/cleanup-guests.js';
import { registerAuthHook } from './middleware/auth.js';
import { authRoutes } from './routes/auth.js';
import { meRoutes } from './routes/me.js';
import { publicRoutes } from './routes/public.js';
import { webhookRoutes } from './routes/webhooks.js';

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

  // Register webhook content-type parser BEFORE other routes so the raw body
  // hook is in place when the webhook route fires.
  await app.register(webhookRoutes);

  await registerAuthHook(app);

  await app.register(authRoutes);
  await app.register(publicRoutes);
  await app.register(meRoutes);

  app.get('/health', async () => ({ status: 'ok', timestamp: new Date().toISOString() }));
  app.get('/api/health', async () => ({ status: 'ok', timestamp: new Date().toISOString() }));

  return app;
}

async function main() {
  const app = await buildApp();

  await app.listen({ port: env.API_PORT, host: '0.0.0.0' });

  const io = new SocketIOServer(app.server, {
    cors: { origin: env.APP_URL, credentials: true },
  });
  io.on('connection', (socket) => {
    app.log.debug({ socketId: socket.id }, 'socket connected');
  });

  scheduleGuestCleanup(app.log);

  app.log.info(`API listening on http://localhost:${env.API_PORT}`);
}

if (process.argv[1]?.endsWith('server.js') || process.argv[1]?.endsWith('server.ts')) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
