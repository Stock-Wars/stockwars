import { verifyToken } from '@clerk/backend';
import type { FastifyBaseLogger } from 'fastify';
import type { Server as SocketIOServer } from 'socket.io';
import { clerkEnabled, env } from '../config.js';
import { prisma } from '../lib/prisma.js';

const CLAN_ROOM_PREFIX = 'clan:';

export function roomForClan(clanId: string): string {
  return `${CLAN_ROOM_PREFIX}${clanId}`;
}

/**
 * `/clan-chat` namespace. Connections are authed against the
 * client-supplied Clerk session JWT exactly like the /stocks
 * namespace. Once connected, a socket can subscribe to a single
 * clan room — the user's CURRENT clan, looked up against
 * `ClanMember.userId`. Subscribing to anyone else's room is a
 * silent no-op so a hostile client can't farm membership maps.
 *
 * Broadcasts on a clan room are emitted by the chat service when a
 * USER message is posted, and by the clans service when a SYSTEM_*
 * row is written (join / leave / kick / disband).
 */
export function registerClanChatNamespace(io: SocketIOServer, log: FastifyBaseLogger): void {
  const nsp = io.of('/clan-chat');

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
    log.debug({ socketId: socket.id, userId: socket.data.userId }, 'clan-chat socket connected');

    socket.on('subscribe:clan', async (payload: { clanId?: unknown } | undefined) => {
      const clanId = typeof payload?.clanId === 'string' ? payload.clanId : null;
      const userId = socket.data.userId;
      if (!clanId || !userId) return;
      // Member-only subscription. Anonymous lurking is blocked here
      // because the http /messages endpoint also requires membership;
      // the socket has to match that gate or a stale membership could
      // keep receiving messages after a kick.
      const member = await prisma.clanMember.findUnique({
        where: { userId },
        select: { clanId: true },
      });
      if (!member || member.clanId !== clanId) return;
      socket.join(roomForClan(clanId));
    });

    socket.on('unsubscribe:clan', (payload: { clanId?: unknown } | undefined) => {
      const clanId = typeof payload?.clanId === 'string' ? payload.clanId : null;
      if (!clanId) return;
      socket.leave(roomForClan(clanId));
    });

    socket.on('disconnect', (reason) => {
      log.debug(
        { socketId: socket.id, userId: socket.data.userId, reason },
        'clan-chat socket disconnected',
      );
    });
  });
}
