import cors from '@fastify/cors';
import Fastify from 'fastify';
import { Server as SocketIOServer } from 'socket.io';
import { env } from './config.js';

async function buildApp() {
  const app = Fastify({
    logger: {
      level: env.NODE_ENV === 'production' ? 'info' : 'debug',
    },
  });

  await app.register(cors, {
    origin: env.NODE_ENV === 'development' ? [env.APP_URL, 'http://localhost:3000'] : env.APP_URL,
    credentials: true,
  });

  app.get('/health', async () => ({
    status: 'ok',
    timestamp: new Date().toISOString(),
  }));

  return app;
}

async function main() {
  const app = await buildApp();

  await app.listen({ port: env.API_PORT, host: '0.0.0.0' });

  // Attach Socket.IO to Fastify's underlying HTTP server. No events are
  // registered yet — wired up so the connection upgrade path is reachable.
  const io = new SocketIOServer(app.server, {
    cors: { origin: env.APP_URL, credentials: true },
  });
  io.on('connection', (socket) => {
    app.log.debug({ socketId: socket.id }, 'socket connected');
  });

  app.log.info(`API listening on http://localhost:${env.API_PORT}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
