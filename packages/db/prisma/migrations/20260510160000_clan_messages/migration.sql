-- VIP Clans — per-clan chat thread (May 2026).
--
-- USER rows hold member-typed messages; SYSTEM_* rows are written by
-- the clans service on join / leave / kick / disband so the chat has
-- a complete record of who came and went. System rows leave `userId`
-- null and put the trigger user (if any) in `actorId`; the optional
-- `subjectId` records the user the action was ABOUT (e.g. the kicked
-- member). The chat renderer composes the line from `kind` + the two
-- ids — `body` stays empty for system rows.
--
-- Soft-delete via `deletedAt` mirrors the existing Comment model.

CREATE TYPE "ClanMessageKind" AS ENUM (
    'USER',
    'SYSTEM_JOIN',
    'SYSTEM_LEAVE',
    'SYSTEM_KICK',
    'SYSTEM_DISBAND'
);

CREATE TABLE "ClanMessage" (
    "id"        TEXT NOT NULL,
    "clanId"    TEXT NOT NULL,
    "kind"      "ClanMessageKind" NOT NULL DEFAULT 'USER',
    "userId"    TEXT,
    "body"      VARCHAR(500) NOT NULL,
    "actorId"   TEXT,
    "subjectId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "ClanMessage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ClanMessage_clanId_createdAt_idx" ON "ClanMessage"("clanId", "createdAt" DESC);
CREATE INDEX "ClanMessage_userId_createdAt_idx" ON "ClanMessage"("userId", "createdAt" DESC);

ALTER TABLE "ClanMessage"
    ADD CONSTRAINT "ClanMessage_clanId_fkey"
    FOREIGN KEY ("clanId") REFERENCES "Clan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClanMessage"
    ADD CONSTRAINT "ClanMessage_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ClanMessage"
    ADD CONSTRAINT "ClanMessage_actorId_fkey"
    FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
