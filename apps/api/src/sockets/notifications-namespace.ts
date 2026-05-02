import { verifyToken } from '@clerk/backend';
import type { FastifyBaseLogger } from 'fastify';
import type { Server as SocketIOServer } from 'socket.io';
import { clerkEnabled, env } from '../config.js';
import { prisma } from '../lib/prisma.js';

const USER_ROOM_PREFIX = 'user:';

export function roomForUser(userId: string): string {
  return `${USER_ROOM_PREFIX}${userId}`;
}

/**
 * /notifications namespace — user-scoped, not stock-scoped. Each
 * connected client joins exactly one room: their own user id. The
 * notification fan-out helper in broadcast.ts emits into that room.
 *
 * Auth flow mirrors /stocks: Clerk session token in handshake auth,
 * verify, resolve to internal user id, reject if not provisioned.
 */
export function registerNotificationsNamespace(io: SocketIOServer, log: FastifyBaseLogger): void {
  const nsp = io.of('/notifications');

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
    const userId = socket.data.userId;
    if (!userId) {
      socket.disconnect(true);
      return;
    }
    socket.join(roomForUser(userId));
    log.debug({ socketId: socket.id, userId }, 'notifications socket connected');

    socket.on('disconnect', (reason) => {
      log.debug({ socketId: socket.id, userId, reason }, 'notifications socket disconnected');
    });
  });
}
