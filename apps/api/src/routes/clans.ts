import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  AlreadyInClanError,
  ClanDisbandedError,
  ClanInvalidSlugError,
  ClanInviteAlreadyPendingError,
  ClanInviteNotFoundError,
  ClanInviteOnlyError,
  ClanNameTakenError,
  ClanNotFoundError,
  ClanRoleRequiredError,
  ClanSlugTakenError,
  NotClanMemberError,
  NotInClanError,
  OwnerCannotLeaveError,
  UserBannedError,
  UserNotFoundError,
  VipRequiredError,
} from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { requireUser } from '../middleware/auth.js';
import { requireNotBanned } from '../middleware/require-not-banned.js';
import {
  ClanMessageRejectedError,
  listClanMessages,
  postClanMessage,
} from '../services/clan-chat.js';
import {
  createClan,
  disbandClan,
  getClanById,
  getClanBySlug,
  getMyClanMembership,
  inviteToClan,
  joinClan,
  kickClanMember,
  leaveClan,
  listClanMembers,
  listClans,
  listMyClanInvites,
  respondToInvite,
  revokeInvite,
  setClanMemberRole,
  transferClanOwnership,
  updateClan,
} from '../services/clans.js';
import { discoveryItemsForStockIds } from '../services/discovery.js';
import { isVip } from '../services/vip.js';
import { broadcastClanMessageNew } from '../sockets/broadcast.js';

const SlugParam = z.object({ slug: z.string().min(1).max(64) });
const ClanIdParam = z.object({ clanId: z.string().min(1).max(64) });
const InviteIdParam = z.object({ inviteId: z.string().min(1).max(64) });

const VisibilityEnum = z.enum(['PUBLIC', 'INVITE_ONLY']);

const CreateClanBody = z.object({
  slug: z.string().min(3).max(32),
  name: z.string().min(1).max(60),
  description: z.string().max(500).optional(),
  imageUrl: z.string().max(2_500_000).nullable().optional(),
  visibility: VisibilityEnum.optional(),
});

const UpdateClanBody = z.object({
  name: z.string().min(1).max(60).optional(),
  description: z.string().max(500).nullable().optional(),
  imageUrl: z.string().max(2_500_000).nullable().optional(),
  visibility: VisibilityEnum.optional(),
});

const InviteBody = z.object({
  inviteeUserId: z.string().min(1).max(64),
});

const RespondInviteBody = z.object({
  accept: z.boolean(),
});

const TransferBody = z.object({
  toUserId: z.string().min(1).max(64),
});

const SetRoleBody = z.object({
  targetUserId: z.string().min(1).max(64),
  role: z.enum(['ADMIN', 'MEMBER']),
});

const KickBody = z.object({
  targetUserId: z.string().min(1).max(64),
});

const MessageBody = z.object({
  body: z.string().min(1).max(500),
});

const ListQuery = z.object({
  search: z.string().max(64).optional(),
  visibility: VisibilityEnum.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

type ReplyLike = {
  code: (n: number) => { send: (b: unknown) => unknown };
};

// Maps every clan-service error to the right HTTP code in one place
// so individual route handlers don't repeat the ladder.
function mapClanError(err: unknown, reply: ReplyLike): unknown {
  if (err instanceof VipRequiredError) {
    return reply.code(403).send({ error: 'vip_required', feature: err.feature });
  }
  if (err instanceof UserBannedError) {
    return reply.code(403).send({ error: 'banned', reason: err.reason });
  }
  if (err instanceof UserNotFoundError) {
    return reply.code(404).send({ error: 'user_not_found' });
  }
  if (err instanceof ClanNotFoundError) {
    return reply.code(404).send({ error: 'clan_not_found' });
  }
  if (err instanceof ClanDisbandedError) {
    return reply.code(410).send({ error: 'clan_disbanded' });
  }
  if (err instanceof ClanSlugTakenError) {
    return reply.code(409).send({ error: 'clan_slug_taken', slug: err.slug });
  }
  if (err instanceof ClanNameTakenError) {
    return reply.code(409).send({ error: 'clan_name_taken', name: err.clanName });
  }
  if (err instanceof ClanInvalidSlugError) {
    return reply.code(400).send({ error: 'clan_invalid', message: err.message });
  }
  if (err instanceof AlreadyInClanError) {
    return reply.code(409).send({ error: 'already_in_clan', clanId: err.clanId });
  }
  if (err instanceof NotInClanError) {
    return reply.code(404).send({ error: 'not_in_clan' });
  }
  if (err instanceof NotClanMemberError) {
    return reply.code(403).send({ error: 'not_clan_member' });
  }
  if (err instanceof ClanRoleRequiredError) {
    return reply.code(403).send({ error: 'clan_role_required', required: err.required });
  }
  if (err instanceof ClanInviteOnlyError) {
    return reply.code(403).send({ error: 'clan_invite_only' });
  }
  if (err instanceof ClanInviteNotFoundError) {
    return reply.code(404).send({ error: 'clan_invite_not_found' });
  }
  if (err instanceof ClanInviteAlreadyPendingError) {
    return reply.code(409).send({ error: 'clan_invite_already_pending' });
  }
  if (err instanceof OwnerCannotLeaveError) {
    return reply.code(409).send({ error: 'owner_cannot_leave' });
  }
  throw err;
}

function clanToDTO(clan: {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  ownerId: string;
  visibility: 'PUBLIC' | 'INVITE_ONLY';
  memberCount: number;
  createdAt: Date;
  updatedAt: Date;
  disbandedAt: Date | null;
}) {
  return {
    id: clan.id,
    slug: clan.slug,
    name: clan.name,
    description: clan.description,
    imageUrl: clan.imageUrl,
    ownerId: clan.ownerId,
    visibility: clan.visibility,
    memberCount: clan.memberCount,
    createdAt: clan.createdAt.toISOString(),
    updatedAt: clan.updatedAt.toISOString(),
    disbandedAt: clan.disbandedAt ? clan.disbandedAt.toISOString() : null,
  };
}

export async function clanRoutes(app: FastifyInstance): Promise<void> {
  // ------------- discovery / list -------------
  app.get('/api/clans', async (req) => {
    const parsed = ListQuery.parse(req.query);
    const clans = await listClans({
      search: parsed.search,
      visibility: parsed.visibility,
      limit: parsed.limit,
      offset: parsed.offset,
    });
    return {
      clans: clans.map((c) => ({
        ...clanToDTO(c),
        stocksCount: c._count?.stocks ?? 0,
      })),
    };
  });

  app.get('/api/clans/me', async (req) => {
    const user = requireUser(req);
    const membership = await getMyClanMembership(user.id);
    if (!membership) return { clan: null, role: null };
    const clan = await getClanById(membership.clanId);
    if (!clan) return { clan: null, role: null };
    return { clan: clanToDTO(clan), role: membership.role };
  });

  app.get('/api/clans/me/invites', async (req) => {
    const user = requireUser(req);
    const invites = await listMyClanInvites(user.id);
    return {
      invites: invites.map((i) => ({
        id: i.id,
        clan: {
          id: i.clan.id,
          slug: i.clan.slug,
          name: i.clan.name,
          imageUrl: i.clan.imageUrl,
          memberCount: i.clan.memberCount,
        },
        inviter: { id: i.inviter.id, username: i.inviter.username },
        createdAt: i.createdAt.toISOString(),
      })),
    };
  });

  // ------------- detail (members can see full data, non-members get the summary) -------------
  app.get('/api/clans/:slug', async (req, reply) => {
    const user = requireUser(req);
    const { slug } = SlugParam.parse(req.params);
    const clan = await getClanBySlug(slug);
    if (!clan) return reply.code(404).send({ error: 'clan_not_found' });
    if (clan.disbandedAt) return reply.code(410).send({ error: 'clan_disbanded' });

    const membership = await prisma.clanMember.findUnique({ where: { userId: user.id } });
    const isMember = membership?.clanId === clan.id;
    return {
      clan: clanToDTO(clan),
      viewer: {
        isMember,
        role: isMember ? membership?.role : null,
        // INVITE_ONLY clans surface the pending-invite flag so the
        // frontend can show a "You've been invited" CTA without an
        // extra round-trip.
        hasPendingInvite: isMember
          ? false
          : Boolean(
              await prisma.clanInvite.findFirst({
                where: { clanId: clan.id, inviteeId: user.id, status: 'PENDING' },
                select: { id: true },
              }),
            ),
      },
    };
  });

  // ------------- create / update / disband -------------
  app.post('/api/clans', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    const parsed = CreateClanBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
    }
    try {
      const clan = await createClan({
        userId: user.id,
        slug: parsed.data.slug,
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        imageUrl: parsed.data.imageUrl ?? null,
        visibility: parsed.data.visibility,
      });
      return { clan: clanToDTO(clan) };
    } catch (err) {
      return mapClanError(err, reply);
    }
  });

  app.patch('/api/clans/:clanId', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    const { clanId } = ClanIdParam.parse(req.params);
    const parsed = UpdateClanBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
    }
    try {
      const clan = await updateClan({
        userId: user.id,
        clanId,
        name: parsed.data.name,
        description: parsed.data.description,
        imageUrl: parsed.data.imageUrl,
        visibility: parsed.data.visibility,
      });
      return { clan: clanToDTO(clan) };
    } catch (err) {
      return mapClanError(err, reply);
    }
  });

  app.delete('/api/clans/:clanId', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    const { clanId } = ClanIdParam.parse(req.params);
    try {
      const result = await disbandClan({ userId: user.id, clanId });
      return {
        clanId: result.clanId,
        liquidatedCents: result.liquidatedCents.toString(),
        membersAffected: result.membersAffected,
      };
    } catch (err) {
      return mapClanError(err, reply);
    }
  });

  // ------------- membership -------------
  app.post('/api/clans/:clanId/join', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    const { clanId } = ClanIdParam.parse(req.params);
    try {
      const member = await joinClan({ userId: user.id, clanId });
      return { ok: true, role: member.role };
    } catch (err) {
      return mapClanError(err, reply);
    }
  });

  app.post('/api/clans/me/leave', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    try {
      const result = await leaveClan(user.id);
      return {
        ok: true,
        clanId: result.clanId,
        liquidatedCents: result.liquidatedCents.toString(),
      };
    } catch (err) {
      return mapClanError(err, reply);
    }
  });

  app.post('/api/clans/:clanId/transfer', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    const { clanId } = ClanIdParam.parse(req.params);
    const parsed = TransferBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
    }
    try {
      const clan = await transferClanOwnership({
        userId: user.id,
        clanId,
        toUserId: parsed.data.toUserId,
      });
      return { clan: clanToDTO(clan) };
    } catch (err) {
      return mapClanError(err, reply);
    }
  });

  app.post('/api/clans/:clanId/role', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    const { clanId } = ClanIdParam.parse(req.params);
    const parsed = SetRoleBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
    }
    try {
      const member = await setClanMemberRole({
        userId: user.id,
        clanId,
        targetUserId: parsed.data.targetUserId,
        role: parsed.data.role,
      });
      return { ok: true, member: { userId: member.userId, role: member.role } };
    } catch (err) {
      return mapClanError(err, reply);
    }
  });

  app.post('/api/clans/:clanId/kick', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    const { clanId } = ClanIdParam.parse(req.params);
    const parsed = KickBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
    }
    try {
      const result = await kickClanMember({
        userId: user.id,
        clanId,
        targetUserId: parsed.data.targetUserId,
      });
      return { ok: true, liquidatedCents: result.liquidatedCents.toString() };
    } catch (err) {
      return mapClanError(err, reply);
    }
  });

  app.get('/api/clans/:clanId/members', async (req, reply) => {
    const user = requireUser(req);
    const { clanId } = ClanIdParam.parse(req.params);
    const clan = await getClanById(clanId);
    if (!clan) return reply.code(404).send({ error: 'clan_not_found' });
    if (clan.disbandedAt) return reply.code(410).send({ error: 'clan_disbanded' });

    const membership = await prisma.clanMember.findUnique({ where: { userId: user.id } });
    if (membership?.clanId !== clan.id) {
      return reply.code(403).send({ error: 'not_clan_member' });
    }
    const members = await listClanMembers(clan.id);
    return {
      members: members.map((m) => ({
        userId: m.userId,
        username: m.username,
        role: m.role,
        joinedAt: m.joinedAt.toISOString(),
        profileImageUrl: m.profileImageUrl,
        vipUsernameColor: m.vipUsernameColor,
      })),
    };
  });

  app.get('/api/clans/:clanId/stocks', async (req, reply) => {
    const user = requireUser(req);
    const { clanId } = ClanIdParam.parse(req.params);
    const clan = await getClanById(clanId);
    if (!clan) return reply.code(404).send({ error: 'clan_not_found' });
    if (clan.disbandedAt) return reply.code(410).send({ error: 'clan_disbanded' });

    const membership = await prisma.clanMember.findUnique({ where: { userId: user.id } });
    if (membership?.clanId !== clan.id) {
      return reply.code(403).send({ error: 'not_clan_member' });
    }
    // Order by market cap desc (proxy: cashIn) then createdAt for
    // stability. We resolve IDs first, then hand them to the discovery
    // hydrator so the response carries the same rich shape as the
    // global market — price, 24h delta, holders, like/view counts,
    // creator cosmetics, trending flag.
    const ordered = await prisma.stock.findMany({
      where: { clanId: clan.id, status: { in: ['ACTIVE', 'LISTED'] } },
      orderBy: [{ cashIn: 'desc' }, { createdAt: 'desc' }],
      select: { id: true },
    });
    const items = await discoveryItemsForStockIds({
      stockIds: ordered.map((s) => s.id),
      viewerUserId: user.id,
    });
    return { items };
  });

  // ------------- invites -------------
  app.post('/api/clans/:clanId/invites', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    const { clanId } = ClanIdParam.parse(req.params);
    const parsed = InviteBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
    }
    try {
      const invite = await inviteToClan({
        inviterId: user.id,
        inviteeUserId: parsed.data.inviteeUserId,
        clanId,
      });
      return {
        invite: {
          id: invite.id,
          clanId: invite.clanId,
          inviteeId: invite.inviteeId,
          status: invite.status,
          createdAt: invite.createdAt.toISOString(),
        },
      };
    } catch (err) {
      return mapClanError(err, reply);
    }
  });

  app.post('/api/clan-invites/:inviteId/respond', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    const { inviteId } = InviteIdParam.parse(req.params);
    const parsed = RespondInviteBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
    }
    try {
      const result = await respondToInvite({
        userId: user.id,
        inviteId,
        accept: parsed.data.accept,
      });
      return { ok: true, joined: result.joined, clanId: result.clanId };
    } catch (err) {
      return mapClanError(err, reply);
    }
  });

  app.delete('/api/clan-invites/:inviteId', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    const { inviteId } = InviteIdParam.parse(req.params);
    try {
      await revokeInvite({ userId: user.id, inviteId });
      return { ok: true };
    } catch (err) {
      return mapClanError(err, reply);
    }
  });

  // VIP probe used by the frontend to gate the create-clan CTA without
  // a separate /api/me/vip endpoint. Returns plain { isVip: boolean }.
  app.get('/api/clans/eligibility', async (req) => {
    const user = requireUser(req);
    return { isVip: await isVip(user.id) };
  });

  // ------------- chat -------------
  app.get('/api/clans/:clanId/messages', async (req, reply) => {
    const user = requireUser(req);
    const { clanId } = ClanIdParam.parse(req.params);
    const q = req.query as { limit?: string; before?: string } | undefined;
    const limit = q?.limit ? Math.max(1, Math.min(100, Number(q.limit))) : undefined;
    const before = q?.before ?? null;
    try {
      const res = await listClanMessages({
        viewerId: user.id,
        clanId,
        limit,
        beforeId: before,
      });
      return res;
    } catch (err) {
      return mapClanError(err, reply);
    }
  });

  app.post('/api/clans/:clanId/messages', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    const { clanId } = ClanIdParam.parse(req.params);
    const parsed = MessageBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
    }
    try {
      const message = await postClanMessage({
        userId: user.id,
        clanId,
        body: parsed.data.body,
      });
      broadcastClanMessageNew(clanId, message);
      return { message };
    } catch (err) {
      if (err instanceof ClanMessageRejectedError) {
        return reply.code(400).send({ error: 'clan_message_rejected', reason: err.reason });
      }
      return mapClanError(err, reply);
    }
  });
}
