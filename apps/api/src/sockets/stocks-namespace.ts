import { verifyToken } from '@clerk/backend';
import type { FastifyBaseLogger } from 'fastify';
import type { Server as SocketIOServer } from 'socket.io';
import { clerkEnabled, env } from '../config.js';
import { prisma } from '../lib/prisma.js';

declare module 'socket.io' {
  interface SocketData {
    userId?: string;
    clerkUserId?: string;
  }
}

const STOCK_ROOM_PREFIX = 'stock:';

function roomForStock(stockId: string): string {
  return `${STOCK_ROOM_PREFIX}${stockId}`;
}

/**
 * Register the /stocks namespace. Connections are authenticated via the
 * client-supplied Clerk session token (same JWT we accept on HTTP). Once
 * authenticated, clients can join/leave stock rooms — broadcasts on those
 * rooms come from the trade service after it commits.
 */
export function registerStocksNamespace(io: SocketIOServer, log: FastifyBaseLogger): void {
  const nsp = io.of('/stocks');

  nsp.use(async (socket, next) => {
    if (!clerkEnabled || !env.CLERK_SECRET_KEY) {
      return next(new Error('auth_disabled'));
    }
    const token = socket.handshake.auth?.token as string | undefined;
    if (!token) return next(new Error('unauthenticated'));

    let clerkUserId: string;
    try {
      const verified = await verifyToken(token, { secretKey: env.CLERK_SECRET_KEY });
      clerkUserId = verified.sub;
    } catch (_err) {
      return next(new Error('invalid_token'));
    }

    // Resolve to our internal user id so subscriptions can be reasoned
    // about by Postgres user, not Clerk session. We don't lazily provision
    // here — sockets are read-only as far as the user row is concerned, so
    // if the row hasn't been created yet by a prior HTTP call, reject and
    // let the next API request handle provisioning.
    const user = await prisma.user.findUnique({
      where: { clerkId: clerkUserId },
      select: { id: true, isBanned: true },
    });
    if (!user) return next(new Error('user_not_provisioned'));
    if (user.isBanned) return next(new Error('banned'));

    socket.data.userId = user.id;
    socket.data.clerkUserId = clerkUserId;
    next();
  });

  nsp.on('connection', (socket) => {
    log.debug({ socketId: socket.id, userId: socket.data.userId }, 'stocks socket connected');

    socket.on('subscribe:stock', (payload: { stockId?: unknown } | undefined) => {
      const stockId = typeof payload?.stockId === 'string' ? payload.stockId : null;
      if (!stockId) return;
      socket.join(roomForStock(stockId));
    });

    socket.on('unsubscribe:stock', (payload: { stockId?: unknown } | undefined) => {
      const stockId = typeof payload?.stockId === 'string' ? payload.stockId : null;
      if (!stockId) return;
      socket.leave(roomForStock(stockId));
    });

    socket.on('disconnect', (reason) => {
      log.debug(
        { socketId: socket.id, userId: socket.data.userId, reason },
        'stocks socket disconnected',
      );
    });
  });
}

export { roomForStock };
