import { cashForShares } from '@stockwars/config';
import type { Clan, ClanMember, ClanRole, ClanVisibility, Prisma } from '@stockwars/db';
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
import { containsProfanity } from '../lib/profanity.js';
import { broadcastClanMessageNew } from '../sockets/broadcast.js';
import { applyBalanceChange } from './balance.js';
import { postSystemClanMessage } from './clan-chat.js';
import { isVip } from './vip.js';

/**
 * VIP Clans. A clan is a private group of VIPs that owns its own scoped
 * stocks (Stock.clanId set). Membership is one-clan-per-user — enforced
 * by the unique constraint on ClanMember.userId. Switching clans is a
 * leaveClan + joinClan sequence; the leave step atomically liquidates
 * every clan-scoped holding the user owned in their old clan (FORCE_LIQUIDATION
 * trades + REFUND balance changes) so the user can never carry positions
 * out of a clan they no longer belong to.
 *
 * VIP gating happens at every entry point that *grants* clan privilege
 * (createClan, joinClan, inviteToClan as inviter, accepting an invite as
 * invitee). Per product decision: existing members who lapse VIP are
 * NOT auto-ejected — they keep the read-only seat but lose the ability
 * to create / trade clan-scoped stocks. Those gates live in stocks.ts
 * and trades.ts where they belong.
 */

// Slug is also used as the URL segment for /clans/[slug]. Lowercase
// alphanumeric + single-hyphen separators, 3–32 chars, must start AND
// end with an alphanumeric character (no leading/trailing/consecutive
// hyphens). Same pattern as a typical GitHub-org-style slug.
const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){1,30}[a-z0-9]$/;
const NAME_MAX = 60;
const DESCRIPTION_MAX = 500;

export type ClanWithCounts = Clan & { _count?: { members: number; stocks: number } };

export type CreateClanInput = {
  userId: string;
  slug: string;
  name: string;
  description?: string | null;
  imageUrl?: string | null;
  visibility?: ClanVisibility;
};

export type UpdateClanInput = {
  userId: string;
  clanId: string;
  name?: string;
  description?: string | null;
  imageUrl?: string | null;
  visibility?: ClanVisibility;
};

function normalizeSlug(raw: string): string {
  return raw.trim().toLowerCase();
}

function validateSlug(slug: string): void {
  if (!SLUG_REGEX.test(slug)) {
    throw new ClanInvalidSlugError(
      'must be 3–32 lowercase letters, numbers, or hyphens (no leading/trailing/consecutive hyphens)',
    );
  }
}

function validateName(name: string): void {
  if (name.length === 0 || name.length > NAME_MAX) {
    throw new ClanInvalidSlugError(`name must be 1-${NAME_MAX} chars`);
  }
  if (containsProfanity(name)) {
    throw new ClanInvalidSlugError('name rejected by profanity filter');
  }
}

function validateDescription(description: string | null | undefined): void {
  if (!description) return;
  if (description.length > DESCRIPTION_MAX) {
    throw new ClanInvalidSlugError(`description must be ≤${DESCRIPTION_MAX} chars`);
  }
  if (containsProfanity(description)) {
    throw new ClanInvalidSlugError('description rejected by profanity filter');
  }
}

/**
 * Read-side helpers. None of these mutate; safe to compose freely.
 */

export async function getClanBySlug(slug: string): Promise<Clan | null> {
  return prisma.clan.findUnique({ where: { slug: normalizeSlug(slug) } });
}

export async function getClanById(clanId: string): Promise<Clan | null> {
  return prisma.clan.findUnique({ where: { id: clanId } });
}

export async function getMyClanMembership(userId: string): Promise<ClanMember | null> {
  return prisma.clanMember.findUnique({ where: { userId } });
}

export async function isClanMember(
  userId: string,
  clanId: string,
  client: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<boolean> {
  const m = await client.clanMember.findUnique({
    where: { userId },
    select: { clanId: true },
  });
  return m?.clanId === clanId;
}

export async function listClans(args: {
  search?: string;
  visibility?: ClanVisibility;
  limit: number;
  offset: number;
}): Promise<ClanWithCounts[]> {
  const where: Prisma.ClanWhereInput = {
    disbandedAt: null,
    ...(args.visibility ? { visibility: args.visibility } : {}),
    ...(args.search
      ? {
          OR: [
            { name: { contains: args.search, mode: 'insensitive' } },
            { slug: { contains: args.search.toLowerCase() } },
          ],
        }
      : {}),
  };
  return prisma.clan.findMany({
    where,
    orderBy: [{ memberCount: 'desc' }, { createdAt: 'desc' }],
    take: Math.min(Math.max(args.limit, 1), 100),
    skip: Math.max(args.offset, 0),
    include: { _count: { select: { members: true, stocks: true } } },
  });
}

export async function listClanMembers(clanId: string): Promise<
  Array<{
    userId: string;
    username: string;
    role: ClanRole;
    joinedAt: Date;
    profileImageUrl: string | null;
    vipUsernameColor: string | null;
  }>
> {
  const rows = await prisma.clanMember.findMany({
    where: { clanId },
    orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
    select: {
      userId: true,
      role: true,
      joinedAt: true,
      user: {
        select: { username: true, profileImageUrl: true, vipUsernameColor: true },
      },
    },
  });
  return rows.map((r) => ({
    userId: r.userId,
    username: r.user.username,
    role: r.role,
    joinedAt: r.joinedAt,
    profileImageUrl: r.user.profileImageUrl,
    vipUsernameColor: r.user.vipUsernameColor,
  }));
}

export async function listMyClanInvites(userId: string) {
  return prisma.clanInvite.findMany({
    where: { inviteeId: userId, status: 'PENDING' },
    orderBy: { createdAt: 'desc' },
    include: {
      clan: { select: { id: true, slug: true, name: true, imageUrl: true, memberCount: true } },
      inviter: { select: { id: true, username: true } },
    },
  });
}

/**
 * Create a clan. The caller becomes its OWNER member in the same
 * transaction — no clan can ever exist without a member, so this
 * pairing is atomic.
 *
 * VIP gate is required. The slug uniqueness race is closed by the
 * unique index on Clan.slug; we still pre-check for a friendlier 409.
 * Caller's existing clan membership (if any) blocks creation — the
 * "one clan per user" invariant means an owner must leave/disband
 * their current clan before founding a new one.
 */
export async function createClan(input: CreateClanInput): Promise<Clan> {
  const slug = normalizeSlug(input.slug);
  validateSlug(slug);
  const name = input.name.trim();
  validateName(name);
  const description = input.description?.trim() || null;
  validateDescription(description);

  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { id: true, isBanned: true, banReason: true },
  });
  if (!user) throw new UserNotFoundError(input.userId);
  if (user.isBanned) throw new UserBannedError(user.id, user.banReason);

  const vip = await isVip(user.id);
  if (!vip) throw new VipRequiredError('clans');

  const existingMembership = await prisma.clanMember.findUnique({ where: { userId: user.id } });
  if (existingMembership) throw new AlreadyInClanError(existingMembership.clanId);

  const dup = await prisma.clan.findUnique({ where: { slug } });
  if (dup) throw new ClanSlugTakenError(slug);

  // Name uniqueness is service-layer only (case-insensitive, ignores
  // disbanded clans so the name frees up after disband — mirrors the
  // ticker / stock-name pattern).
  const dupName = await prisma.clan.findFirst({
    where: {
      name: { equals: name, mode: 'insensitive' },
      disbandedAt: null,
    },
    select: { id: true },
  });
  if (dupName) throw new ClanNameTakenError(name);

  return prisma.$transaction(async (tx) => {
    // Re-read inside the tx to close the slug + membership races.
    const dupTx = await tx.clan.findUnique({ where: { slug } });
    if (dupTx) throw new ClanSlugTakenError(slug);
    const memTx = await tx.clanMember.findUnique({ where: { userId: user.id } });
    if (memTx) throw new AlreadyInClanError(memTx.clanId);

    const clan = await tx.clan.create({
      data: {
        slug,
        name,
        description,
        imageUrl: input.imageUrl ?? null,
        ownerId: user.id,
        visibility: input.visibility ?? 'PUBLIC',
        memberCount: 1,
      },
    });
    await tx.clanMember.create({
      data: {
        clanId: clan.id,
        userId: user.id,
        role: 'OWNER',
      },
    });
    return clan;
  });
}

/**
 * Update editable clan fields. Owner OR admin can change name /
 * description / image / visibility. The slug is intentionally NOT
 * editable — it's the URL identity and changing it breaks every
 * outgoing share link. If renaming-the-URL becomes a real ask, add a
 * separate "transfer slug" flow with a sentinel keep-alive at the old
 * slug for a grace window.
 */
export async function updateClan(input: UpdateClanInput): Promise<Clan> {
  const clan = await prisma.clan.findUnique({ where: { id: input.clanId } });
  if (!clan) throw new ClanNotFoundError(input.clanId);
  if (clan.disbandedAt) throw new ClanDisbandedError(clan.id);

  const member = await prisma.clanMember.findUnique({ where: { userId: input.userId } });
  if (!member || member.clanId !== clan.id) {
    throw new NotClanMemberError(clan.id, input.userId);
  }
  if (member.role !== 'OWNER' && member.role !== 'ADMIN') {
    throw new ClanRoleRequiredError('ADMIN_OR_OWNER');
  }

  if (input.name !== undefined) {
    const nextName = input.name.trim();
    validateName(nextName);
    // Allow keeping the current name (case-only changes are fine for the
    // same clan); reject if any OTHER non-disbanded clan already uses it.
    if (nextName.toLowerCase() !== clan.name.toLowerCase()) {
      const dupName = await prisma.clan.findFirst({
        where: {
          name: { equals: nextName, mode: 'insensitive' },
          disbandedAt: null,
          NOT: { id: clan.id },
        },
        select: { id: true },
      });
      if (dupName) throw new ClanNameTakenError(nextName);
    }
  }
  if (input.description !== undefined) validateDescription(input.description);

  return prisma.clan.update({
    where: { id: clan.id },
    data: {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.description !== undefined
        ? { description: input.description?.trim() || null }
        : {}),
      ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
      ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
    },
  });
}

/**
 * Join a clan. PUBLIC clans accept any active VIP. INVITE_ONLY clans
 * require the caller to have a PENDING invite for this clan; the
 * invite is consumed (status=ACCEPTED) inside the same transaction
 * that creates the membership row.
 *
 * Caller must not already belong to a clan — switching is leaveClan
 * first, then joinClan.
 */
export async function joinClan(input: { userId: string; clanId: string }): Promise<ClanMember> {
  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { id: true, isBanned: true, banReason: true },
  });
  if (!user) throw new UserNotFoundError(input.userId);
  if (user.isBanned) throw new UserBannedError(user.id, user.banReason);

  const vip = await isVip(user.id);
  if (!vip) throw new VipRequiredError('clans');

  const clan = await prisma.clan.findUnique({ where: { id: input.clanId } });
  if (!clan) throw new ClanNotFoundError(input.clanId);
  if (clan.disbandedAt) throw new ClanDisbandedError(clan.id);

  const existing = await prisma.clanMember.findUnique({ where: { userId: user.id } });
  if (existing) throw new AlreadyInClanError(existing.clanId);

  const { member, systemMessage } = await prisma.$transaction(async (tx) => {
    const memTx = await tx.clanMember.findUnique({ where: { userId: user.id } });
    if (memTx) throw new AlreadyInClanError(memTx.clanId);

    if (clan.visibility === 'INVITE_ONLY') {
      const invite = await tx.clanInvite.findFirst({
        where: { clanId: clan.id, inviteeId: user.id, status: 'PENDING' },
      });
      if (!invite) throw new ClanInviteOnlyError(clan.id);
      await tx.clanInvite.update({
        where: { id: invite.id },
        data: { status: 'ACCEPTED', respondedAt: new Date() },
      });
    }

    const memberRow = await tx.clanMember.create({
      data: {
        clanId: clan.id,
        userId: user.id,
        role: 'MEMBER',
      },
    });
    await tx.clan.update({
      where: { id: clan.id },
      data: { memberCount: { increment: 1 } },
    });
    const sysMsg = await postSystemClanMessage(tx, {
      clanId: clan.id,
      kind: 'SYSTEM_JOIN',
      actorId: user.id,
      subjectId: user.id,
    });
    return { member: memberRow, systemMessage: sysMsg };
  });
  // Broadcast AFTER commit so a separate read connection doesn't see
  // a system row referencing membership the txn hadn't yet exposed.
  broadcastClanMessageNew(clan.id, systemMessage);
  return member;
}

/**
 * Internal helper: liquidate every clan-scoped holding a user owns in
 * the given clan, inside an existing transaction. Mirrors the pattern
 * in admin-stock-actions.forceDeleteStock — for each holding, write a
 * FORCE_LIQUIDATION trade row, refund the cash via applyBalanceChange,
 * delete the holding, and walk the curve back so the next holder gets
 * the same fill the previous one would on a same-block sell.
 *
 * Returns total cents refunded across all liquidated holdings.
 */
async function liquidateUserClanHoldings(
  tx: Prisma.TransactionClient,
  userId: string,
  clanId: string,
): Promise<bigint> {
  const stocks = await tx.stock.findMany({
    where: {
      clanId,
      holdings: { some: { userId, shares: { gt: 0n } } },
    },
    select: { id: true, ticker: true, cashIn: true, sharesOut: true },
  });
  let totalRefunded = 0n;
  for (const stock of stocks) {
    const holding = await tx.holding.findUnique({
      where: { userId_stockId: { userId, stockId: stock.id } },
      select: { id: true, shares: true },
    });
    if (!holding || holding.shares <= 0n) continue;

    let runCashIn = stock.cashIn;
    let runSharesOut = stock.sharesOut;
    const grossCents = cashForShares(runCashIn, runSharesOut, holding.shares);
    if (grossCents <= 0n) {
      await tx.holding.delete({ where: { id: holding.id } });
      continue;
    }

    await tx.trade.create({
      data: {
        userId,
        stockId: stock.id,
        type: 'FORCE_LIQUIDATION',
        shares: holding.shares,
        pricePerShareCents: (grossCents + holding.shares - 1n) / holding.shares,
        totalCents: grossCents,
        feeCents: 0n,
      },
    });
    await applyBalanceChange(
      {
        userId,
        amountCents: grossCents,
        reason: 'REFUND',
        externalRef: `clan_liquidation:${clanId}:${stock.id}:${userId}:${Date.now()}`,
        metadata: {
          clanId,
          stockId: stock.id,
          ticker: stock.ticker,
          shares: holding.shares.toString(),
        },
      },
      tx,
    );
    await tx.holding.delete({ where: { id: holding.id } });

    runCashIn -= grossCents;
    runSharesOut -= holding.shares;
    if (runCashIn < 0n) runCashIn = 0n;
    if (runSharesOut < 0n) runSharesOut = 0n;
    await tx.stock.update({
      where: { id: stock.id },
      data: {
        cashIn: runCashIn,
        sharesOut: runSharesOut,
        holderCount: { decrement: 1 },
      },
    });
    totalRefunded += grossCents;
  }
  return totalRefunded;
}

export type LeaveClanResult = {
  clanId: string;
  liquidatedCents: bigint;
};

/**
 * Leave the user's current clan. Atomically:
 *  1. liquidates every clan-scoped holding the user owns in this clan
 *     (FORCE_LIQUIDATION trades + REFUND balance changes)
 *  2. deletes the ClanMember row
 *  3. decrements Clan.memberCount
 *
 * The owner cannot leave directly — they must transferOwnership first
 * or call disbandClan.
 */
export async function leaveClan(userId: string): Promise<LeaveClanResult> {
  const member = await prisma.clanMember.findUnique({ where: { userId } });
  if (!member) throw new NotInClanError();
  if (member.role === 'OWNER') throw new OwnerCannotLeaveError();

  const { result, systemMessage } = await prisma.$transaction(async (tx) => {
    // Re-read inside the tx so a concurrent transferOwnership doesn't
    // demote the caller mid-flight and let an OWNER skip the guard.
    const memTx = await tx.clanMember.findUnique({ where: { userId } });
    if (!memTx) throw new NotInClanError();
    if (memTx.role === 'OWNER') throw new OwnerCannotLeaveError();

    const liquidatedCents = await liquidateUserClanHoldings(tx, userId, memTx.clanId);
    await tx.clanMember.delete({ where: { id: memTx.id } });
    await tx.clan.update({
      where: { id: memTx.clanId },
      data: { memberCount: { decrement: 1 } },
    });
    const sysMsg = await postSystemClanMessage(tx, {
      clanId: memTx.clanId,
      kind: 'SYSTEM_LEAVE',
      actorId: userId,
      subjectId: userId,
    });
    return {
      result: { clanId: memTx.clanId, liquidatedCents },
      systemMessage: sysMsg,
    };
  });
  broadcastClanMessageNew(result.clanId, systemMessage);
  return result;
}

/**
 * Transfer clan ownership to another current member. Both rows flip
 * inside one transaction: the new owner gets role=OWNER, the previous
 * owner gets role=ADMIN (so they keep the elevated seat without two
 * OWNERs existing simultaneously). Ownership of the clan row itself
 * moves over.
 */
export async function transferClanOwnership(input: {
  userId: string;
  clanId: string;
  toUserId: string;
}): Promise<Clan> {
  if (input.userId === input.toUserId) {
    throw new Error('Cannot transfer ownership to yourself');
  }
  const clan = await prisma.clan.findUnique({ where: { id: input.clanId } });
  if (!clan) throw new ClanNotFoundError(input.clanId);
  if (clan.disbandedAt) throw new ClanDisbandedError(clan.id);
  if (clan.ownerId !== input.userId) throw new ClanRoleRequiredError('OWNER');

  return prisma.$transaction(async (tx) => {
    const owner = await tx.clanMember.findUnique({ where: { userId: input.userId } });
    if (!owner || owner.clanId !== clan.id || owner.role !== 'OWNER') {
      throw new ClanRoleRequiredError('OWNER');
    }
    const next = await tx.clanMember.findUnique({ where: { userId: input.toUserId } });
    if (!next || next.clanId !== clan.id) {
      throw new NotClanMemberError(clan.id, input.toUserId);
    }
    await tx.clanMember.update({ where: { id: owner.id }, data: { role: 'ADMIN' } });
    await tx.clanMember.update({ where: { id: next.id }, data: { role: 'OWNER' } });
    return tx.clan.update({
      where: { id: clan.id },
      data: { ownerId: input.toUserId },
    });
  });
}

/**
 * Set a member's role. OWNER only — admin promotion / demotion, no
 * transferring (use transferClanOwnership for that). Cannot demote
 * the OWNER (they must transfer first).
 */
export async function setClanMemberRole(input: {
  userId: string;
  clanId: string;
  targetUserId: string;
  role: 'ADMIN' | 'MEMBER';
}): Promise<ClanMember> {
  const clan = await prisma.clan.findUnique({ where: { id: input.clanId } });
  if (!clan) throw new ClanNotFoundError(input.clanId);
  if (clan.disbandedAt) throw new ClanDisbandedError(clan.id);
  if (clan.ownerId !== input.userId) throw new ClanRoleRequiredError('OWNER');

  const target = await prisma.clanMember.findUnique({ where: { userId: input.targetUserId } });
  if (!target || target.clanId !== clan.id) {
    throw new NotClanMemberError(clan.id, input.targetUserId);
  }
  if (target.role === 'OWNER') {
    throw new ClanRoleRequiredError('OWNER');
  }
  return prisma.clanMember.update({
    where: { id: target.id },
    data: { role: input.role },
  });
}

/**
 * Disband a clan. OWNER only. Atomically liquidates every member's
 * clan-scoped holdings (so cash returns to the user's main balance),
 * deletes every membership row, and stamps disbandedAt on the clan
 * row. The Clan row itself is kept (NOT deleted) so historical Trade
 * rows pointing at clan-scoped stocks still resolve their clan
 * context.
 */
export async function disbandClan(input: {
  userId: string;
  clanId: string;
}): Promise<{ clanId: string; liquidatedCents: bigint; membersAffected: number }> {
  const clan = await prisma.clan.findUnique({ where: { id: input.clanId } });
  if (!clan) throw new ClanNotFoundError(input.clanId);
  if (clan.disbandedAt) throw new ClanDisbandedError(clan.id);
  if (clan.ownerId !== input.userId) throw new ClanRoleRequiredError('OWNER');

  const { result, systemMessage } = await prisma.$transaction(async (tx) => {
    const members = await tx.clanMember.findMany({
      where: { clanId: clan.id },
      select: { id: true, userId: true },
    });
    let total = 0n;
    for (const m of members) {
      total += await liquidateUserClanHoldings(tx, m.userId, clan.id);
    }
    // System tombstone written BEFORE the memberships are deleted —
    // the chat-list endpoint short-circuits on disbandedAt, so any
    // re-read after this point will 410; the row stays in storage
    // for audit replay.
    const sysMsg = await postSystemClanMessage(tx, {
      clanId: clan.id,
      kind: 'SYSTEM_DISBAND',
      actorId: input.userId,
      subjectId: null,
    });
    await tx.clanMember.deleteMany({ where: { clanId: clan.id } });
    await tx.clanInvite.updateMany({
      where: { clanId: clan.id, status: 'PENDING' },
      data: { status: 'REVOKED', respondedAt: new Date() },
    });
    await tx.clan.update({
      where: { id: clan.id },
      data: { disbandedAt: new Date(), memberCount: 0 },
    });
    return {
      result: {
        clanId: clan.id,
        liquidatedCents: total,
        membersAffected: members.length,
      },
      systemMessage: sysMsg,
    };
  });
  broadcastClanMessageNew(result.clanId, systemMessage);
  return result;
}

/**
 * Create a PENDING invite. Owner / admin only. The invitee must be an
 * active VIP (an invite would be useless otherwise — they couldn't
 * accept it). Self-invites are blocked by the membership check inside
 * the transaction (the inviter is already a member, so the invitee
 * being themselves trips AlreadyInClanError when they try to accept).
 *
 * Idempotent in the sense that a duplicate invite to the same
 * (clan, invitee) while one is still PENDING throws a typed error
 * the route layer maps to 409.
 */
export async function inviteToClan(input: {
  inviterId: string;
  inviteeUserId: string;
  clanId: string;
}) {
  const clan = await prisma.clan.findUnique({ where: { id: input.clanId } });
  if (!clan) throw new ClanNotFoundError(input.clanId);
  if (clan.disbandedAt) throw new ClanDisbandedError(clan.id);

  const inviter = await prisma.clanMember.findUnique({ where: { userId: input.inviterId } });
  if (!inviter || inviter.clanId !== clan.id) {
    throw new NotClanMemberError(clan.id, input.inviterId);
  }
  if (inviter.role !== 'OWNER' && inviter.role !== 'ADMIN') {
    throw new ClanRoleRequiredError('ADMIN_OR_OWNER');
  }

  const invitee = await prisma.user.findUnique({
    where: { id: input.inviteeUserId },
    select: { id: true, isBanned: true },
  });
  if (!invitee) throw new UserNotFoundError(input.inviteeUserId);
  if (invitee.isBanned) throw new UserBannedError(invitee.id, null);

  const existingMembership = await prisma.clanMember.findUnique({
    where: { userId: invitee.id },
  });
  if (existingMembership) throw new AlreadyInClanError(existingMembership.clanId);

  const inviteeVip = await isVip(invitee.id);
  if (!inviteeVip) throw new VipRequiredError('clans_invitee_not_vip');

  const dup = await prisma.clanInvite.findFirst({
    where: { clanId: clan.id, inviteeId: invitee.id, status: 'PENDING' },
  });
  if (dup) throw new ClanInviteAlreadyPendingError();

  return prisma.clanInvite.create({
    data: {
      clanId: clan.id,
      inviterId: input.inviterId,
      inviteeId: invitee.id,
      status: 'PENDING',
    },
  });
}

/**
 * Respond to a pending invite. accept=true joins the clan (same
 * atomic flow as joinClan); accept=false marks the invite DECLINED.
 * Both transitions stamp respondedAt for audit. Caller must be the
 * invitee — owner / admin revocation is a separate flow (revokeInvite).
 */
export async function respondToInvite(input: {
  userId: string;
  inviteId: string;
  accept: boolean;
}): Promise<{ joined: boolean; clanId: string }> {
  const invite = await prisma.clanInvite.findUnique({ where: { id: input.inviteId } });
  if (!invite) throw new ClanInviteNotFoundError(input.inviteId);
  if (invite.status !== 'PENDING') throw new ClanInviteNotFoundError(invite.id);
  if (invite.inviteeId !== input.userId) throw new ClanInviteNotFoundError(invite.id);

  if (!input.accept) {
    await prisma.clanInvite.update({
      where: { id: invite.id },
      data: { status: 'DECLINED', respondedAt: new Date() },
    });
    return { joined: false, clanId: invite.clanId };
  }
  await joinClan({ userId: input.userId, clanId: invite.clanId });
  return { joined: true, clanId: invite.clanId };
}

/**
 * Revoke a pending invite. Owner / admin of the issuing clan only.
 */
export async function revokeInvite(input: {
  userId: string;
  inviteId: string;
}): Promise<void> {
  const invite = await prisma.clanInvite.findUnique({ where: { id: input.inviteId } });
  if (!invite) throw new ClanInviteNotFoundError(input.inviteId);
  if (invite.status !== 'PENDING') throw new ClanInviteNotFoundError(invite.id);

  const member = await prisma.clanMember.findUnique({ where: { userId: input.userId } });
  if (!member || member.clanId !== invite.clanId) {
    throw new NotClanMemberError(invite.clanId, input.userId);
  }
  if (member.role !== 'OWNER' && member.role !== 'ADMIN') {
    throw new ClanRoleRequiredError('ADMIN_OR_OWNER');
  }
  await prisma.clanInvite.update({
    where: { id: invite.id },
    data: { status: 'REVOKED', respondedAt: new Date() },
  });
}

/**
 * Kick a member. OWNER only (admins can't kick admins-or-owner).
 * Same liquidation flow as leaveClan — the kicked user's clan-scoped
 * holdings are auto-settled to their main balance.
 */
export async function kickClanMember(input: {
  userId: string;
  clanId: string;
  targetUserId: string;
}): Promise<{ liquidatedCents: bigint }> {
  if (input.userId === input.targetUserId) {
    throw new Error('Use leaveClan to leave your own clan');
  }
  const clan = await prisma.clan.findUnique({ where: { id: input.clanId } });
  if (!clan) throw new ClanNotFoundError(input.clanId);
  if (clan.disbandedAt) throw new ClanDisbandedError(clan.id);
  if (clan.ownerId !== input.userId) throw new ClanRoleRequiredError('OWNER');

  const { result, systemMessage } = await prisma.$transaction(async (tx) => {
    const target = await tx.clanMember.findUnique({ where: { userId: input.targetUserId } });
    if (!target || target.clanId !== clan.id) {
      throw new NotClanMemberError(clan.id, input.targetUserId);
    }
    if (target.role === 'OWNER') throw new ClanRoleRequiredError('OWNER');

    const liquidatedCents = await liquidateUserClanHoldings(tx, target.userId, clan.id);
    await tx.clanMember.delete({ where: { id: target.id } });
    await tx.clan.update({
      where: { id: clan.id },
      data: { memberCount: { decrement: 1 } },
    });
    const sysMsg = await postSystemClanMessage(tx, {
      clanId: clan.id,
      kind: 'SYSTEM_KICK',
      actorId: input.userId,
      subjectId: target.userId,
    });
    return { result: { liquidatedCents }, systemMessage: sysMsg };
  });
  broadcastClanMessageNew(clan.id, systemMessage);
  return result;
}
