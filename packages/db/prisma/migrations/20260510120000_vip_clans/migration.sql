-- VIP Clans (May 2026).
--
-- Adds a private group system gated entirely on active VIP. A clan owns
-- its own scoped stocks (Stock.clanId set), and only ClanMembers see /
-- trade those stocks. Clan economics (creation cost, AMM curve) are
-- identical to global stocks — the scoping is purely a visibility +
-- access boundary, not a different pricing model.
--
-- One-clan-per-user is enforced by ClanMember.userId UNIQUE. Switching
-- clans requires deleting the row (the leaveClan service does this
-- atomically with the FORCE_LIQUIDATION settlement of every clan-stock
-- holding the user owned).

CREATE TYPE "ClanVisibility" AS ENUM ('PUBLIC', 'INVITE_ONLY');
CREATE TYPE "ClanRole"       AS ENUM ('OWNER', 'ADMIN', 'MEMBER');
CREATE TYPE "ClanInviteStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED');

CREATE TABLE "Clan" (
    "id"          TEXT NOT NULL,
    "slug"        TEXT NOT NULL,
    "name"        VARCHAR(60) NOT NULL,
    "description" VARCHAR(500),
    "imageUrl"    TEXT,
    "ownerId"     TEXT NOT NULL,
    "visibility"  "ClanVisibility" NOT NULL DEFAULT 'PUBLIC',
    "memberCount" INTEGER NOT NULL DEFAULT 1,
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"   TIMESTAMP(3) NOT NULL,
    "disbandedAt" TIMESTAMP(3),

    CONSTRAINT "Clan_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Clan_slug_key"             ON "Clan"("slug");
CREATE        INDEX "Clan_visibility_idx"        ON "Clan"("visibility");
CREATE        INDEX "Clan_memberCount_idx"       ON "Clan"("memberCount" DESC);
CREATE        INDEX "Clan_disbandedAt_idx"       ON "Clan"("disbandedAt");
CREATE        INDEX "Clan_ownerId_idx"           ON "Clan"("ownerId");

ALTER TABLE "Clan"
    ADD CONSTRAINT "Clan_ownerId_fkey"
    FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "ClanMember" (
    "id"       TEXT NOT NULL,
    "clanId"   TEXT NOT NULL,
    "userId"   TEXT NOT NULL,
    "role"     "ClanRole" NOT NULL DEFAULT 'MEMBER',
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClanMember_pkey" PRIMARY KEY ("id")
);

-- One clan per user is enforced here.
CREATE UNIQUE INDEX "ClanMember_userId_key"     ON "ClanMember"("userId");
CREATE        INDEX "ClanMember_clanId_idx"      ON "ClanMember"("clanId");
CREATE        INDEX "ClanMember_clanId_role_idx" ON "ClanMember"("clanId", "role");

ALTER TABLE "ClanMember"
    ADD CONSTRAINT "ClanMember_clanId_fkey"
    FOREIGN KEY ("clanId") REFERENCES "Clan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClanMember"
    ADD CONSTRAINT "ClanMember_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ClanInvite" (
    "id"          TEXT NOT NULL,
    "clanId"      TEXT NOT NULL,
    "inviterId"   TEXT NOT NULL,
    "inviteeId"   TEXT NOT NULL,
    "status"      "ClanInviteStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMP(3),

    CONSTRAINT "ClanInvite_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ClanInvite_inviteeId_status_idx" ON "ClanInvite"("inviteeId", "status");
CREATE INDEX "ClanInvite_clanId_status_idx"    ON "ClanInvite"("clanId", "status");
CREATE INDEX "ClanInvite_clanId_inviteeId_idx" ON "ClanInvite"("clanId", "inviteeId");

ALTER TABLE "ClanInvite"
    ADD CONSTRAINT "ClanInvite_clanId_fkey"
    FOREIGN KEY ("clanId") REFERENCES "Clan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClanInvite"
    ADD CONSTRAINT "ClanInvite_inviterId_fkey"
    FOREIGN KEY ("inviterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClanInvite"
    ADD CONSTRAINT "ClanInvite_inviteeId_fkey"
    FOREIGN KEY ("inviteeId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Stock scoping. NULL = global (the existing behavior); non-null routes the
-- stock through clan-only visibility and trade gates.
ALTER TABLE "Stock" ADD COLUMN "clanId" TEXT;
CREATE INDEX "Stock_clanId_idx" ON "Stock"("clanId");
ALTER TABLE "Stock"
    ADD CONSTRAINT "Stock_clanId_fkey"
    FOREIGN KEY ("clanId") REFERENCES "Clan"("id") ON DELETE SET NULL ON UPDATE CASCADE;
