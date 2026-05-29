import type { ClanMessage, ClanMessageKind, Prisma } from '@stockwars/db';
import {
  ClanDisbandedError,
  ClanNotFoundError,
  NotClanMemberError,
  UserBannedError,
  UserNotFoundError,
} from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { containsProfanity } from '../lib/profanity.js';

/**
 * Per-clan chat. USER messages are member-typed; SYSTEM_* messages are
 * inserted by the clans service when membership changes (join / leave
 * / kick / disband) so the chat thread doubles as an audit log the
 * members can read inline.
 *
 * System message inserts go through `postSystemClanMessage` from
 * inside the clans-service transactions — `clanId` is the only
 * required field on the system path, and we trust the caller to have
 * already verified the actor (we're inside that exact verification
 * txn). The renderer composes the visible line from `kind` + the two
 * ids; `body` stays empty for system rows.
 *
 * Read path supports cursor pagination by message id (createdAt-
 * indexed). Pages are returned newest-first so a fresh viewer sees
 * the latest activity at the top of the list.
 */

const MAX_BODY = 500;
const DEFAULT_PAGE = 50;
const MAX_PAGE = 100;

export class ClanMessageRejectedError extends Error {
  readonly code = 'CLAN_MESSAGE_REJECTED';
  constructor(readonly reason: 'empty' | 'too_long' | 'profanity') {
    super(`Clan message rejected: ${reason}`);
  }
}

export type ClanMessageDTO = {
  id: string;
  clanId: string;
  kind: ClanMessageKind;
  body: string;
  createdAt: string;
  author: {
    id: string;
    username: string;
    profileImageUrl: string | null;
  } | null;
  /**
   * When the author joined the clan THIS message belongs to. ISO
   * string. Null when the author is no longer a member (left, was
   * kicked, or the clan was disbanded). Surfaced inline next to the
   * username so the chat rewards long-time members visibly.
   */
  authorClanJoinedAt: string | null;
  actor: {
    id: string;
    username: string;
  } | null;
  subject: {
    id: string;
    username: string;
  } | null;
};

type ClanMessageWithRelations = ClanMessage & {
  author: { id: string; username: string; profileImageUrl: string | null } | null;
  actor: { id: string; username: string } | null;
};

async function toDTO(
  msg: ClanMessageWithRelations,
  client: Prisma.TransactionClient | typeof prisma = prisma,
  authorClanJoinedAt: Date | null = null,
): Promise<ClanMessageDTO> {
  // `subjectId` is a separate user id (the action's target) and we
  // need to resolve its username. Kept as a one-off lookup rather
  // than a relation to keep the schema lean — the subject role is
  // only meaningful on SYSTEM_KICK and a tiny minority of rows.
  let subject: { id: string; username: string } | null = null;
  if (msg.subjectId) {
    const s = await client.user.findUnique({
      where: { id: msg.subjectId },
      select: { id: true, username: true },
    });
    if (s) subject = s;
  }
  return {
    id: msg.id,
    clanId: msg.clanId,
    kind: msg.kind,
    body: msg.body,
    createdAt: msg.createdAt.toISOString(),
    author: msg.author,
    authorClanJoinedAt: authorClanJoinedAt ? authorClanJoinedAt.toISOString() : null,
    actor: msg.actor,
    subject,
  };
}

export async function listClanMessages(args: {
  viewerId: string;
  clanId: string;
  limit?: number;
  beforeId?: string | null;
}): Promise<{ messages: ClanMessageDTO[]; nextCursor: string | null }> {
  const clan = await prisma.clan.findUnique({ where: { id: args.clanId } });
  if (!clan) throw new ClanNotFoundError(args.clanId);
  if (clan.disbandedAt) throw new ClanDisbandedError(clan.id);
  const member = await prisma.clanMember.findUnique({ where: { userId: args.viewerId } });
  if (!member || member.clanId !== clan.id) {
    throw new NotClanMemberError(clan.id, args.viewerId);
  }
  const limit = Math.min(Math.max(args.limit ?? DEFAULT_PAGE, 1), MAX_PAGE);
  // Cursor: when `beforeId` is set, fetch rows older than the cursor
  // by createdAt+id. Newest-first ordering so the first page is the
  // current state of the conversation.
  const cursor = args.beforeId
    ? await prisma.clanMessage.findUnique({
        where: { id: args.beforeId },
        select: { createdAt: true, id: true },
      })
    : null;
  const rows = await prisma.clanMessage.findMany({
    where: {
      clanId: clan.id,
      deletedAt: null,
      ...(cursor
        ? {
            OR: [
              { createdAt: { lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, id: { lt: cursor.id } },
            ],
          }
        : {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    include: {
      author: { select: { id: true, username: true, profileImageUrl: true } },
      actor: { select: { id: true, username: true } },
    },
  });
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;

  // Batch-load every USER message author's current ClanMember row
  // for this clan in one query. Map by userId so the per-message
  // toDTO call can patch in `authorClanJoinedAt` without N+1 reads.
  // Authors who left or were kicked won't show up here — their
  // `authorClanJoinedAt` lands as null and the UI hides the chip.
  const authorIds = Array.from(
    new Set(
      page.filter((r) => r.kind === 'USER' && r.userId !== null).map((r) => r.userId as string),
    ),
  );
  const memberRows =
    authorIds.length > 0
      ? await prisma.clanMember.findMany({
          where: { clanId: clan.id, userId: { in: authorIds } },
          select: { userId: true, joinedAt: true },
        })
      : [];
  const joinedAtByUser = new Map(memberRows.map((m) => [m.userId, m.joinedAt]));

  const messages = await Promise.all(
    page.map((r) => toDTO(r, prisma, r.userId ? (joinedAtByUser.get(r.userId) ?? null) : null)),
  );
  const nextCursor = hasMore ? (page[page.length - 1]?.id ?? null) : null;
  return { messages, nextCursor };
}

export async function postClanMessage(args: {
  userId: string;
  clanId: string;
  body: string;
}): Promise<ClanMessageDTO> {
  const body = args.body.trim();
  if (body.length === 0) throw new ClanMessageRejectedError('empty');
  if (body.length > MAX_BODY) throw new ClanMessageRejectedError('too_long');
  if (containsProfanity(body)) throw new ClanMessageRejectedError('profanity');

  const user = await prisma.user.findUnique({
    where: { id: args.userId },
    select: { id: true, isBanned: true, banReason: true },
  });
  if (!user) throw new UserNotFoundError(args.userId);
  if (user.isBanned) throw new UserBannedError(user.id, user.banReason);

  const clan = await prisma.clan.findUnique({ where: { id: args.clanId } });
  if (!clan) throw new ClanNotFoundError(args.clanId);
  if (clan.disbandedAt) throw new ClanDisbandedError(clan.id);

  const member = await prisma.clanMember.findUnique({ where: { userId: user.id } });
  if (!member || member.clanId !== clan.id) {
    throw new NotClanMemberError(clan.id, user.id);
  }

  const created = await prisma.clanMessage.create({
    data: {
      clanId: clan.id,
      kind: 'USER',
      userId: user.id,
      body,
    },
    include: {
      author: { select: { id: true, username: true, profileImageUrl: true } },
      actor: { select: { id: true, username: true } },
    },
  });
  // We just verified membership above, so member is guaranteed
  // present — fetch the joinedAt to populate `authorClanJoinedAt`
  // on the broadcast payload.
  const authorMember = await prisma.clanMember.findUnique({
    where: { userId: user.id },
    select: { joinedAt: true },
  });
  return toDTO(created, prisma, authorMember?.joinedAt ?? null);
}

/**
 * Insert a SYSTEM_* row from inside the clans service. Designed to
 * run inside the caller's transaction so the membership change and
 * the chat row commit together — a partial failure leaves no orphan
 * "joined" line for a member who never landed.
 *
 * Returns the row WITH relations so the caller can broadcast it to
 * subscribed clients without a re-fetch.
 */
export async function postSystemClanMessage(
  tx: Prisma.TransactionClient,
  args: {
    clanId: string;
    kind: Exclude<ClanMessageKind, 'USER'>;
    actorId?: string | null;
    subjectId?: string | null;
  },
): Promise<ClanMessageDTO> {
  const created = await tx.clanMessage.create({
    data: {
      clanId: args.clanId,
      kind: args.kind,
      userId: null,
      body: '',
      actorId: args.actorId ?? null,
      subjectId: args.subjectId ?? null,
    },
    include: {
      author: { select: { id: true, username: true, profileImageUrl: true } },
      actor: { select: { id: true, username: true } },
    },
  });
  return toDTO(created, tx);
}
