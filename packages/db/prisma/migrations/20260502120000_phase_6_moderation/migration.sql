-- Phase 6: moderation layer.
--   * Report queue: rebuild ModerationReport with proper enums + reviewer
--     fields. Table is empty (never wired to a UI), so DROP+ADD on changed
--     columns instead of an ALTER...USING dance.
--   * UserStrike audit rows + denorm count on User.
--   * Stock force-action fields (force-rename / force-delete).
--   * User.activeBanUntil (time-bounded write block) + systemAccount marker.
--   * TradeType.FORCE_LIQUIDATION enum value for admin-settled positions.
--   * Seed the system user — reserves the 'system' username and gives auto-
--     generated reports/notifications a stable attribution row.

-- CreateEnum: report taxonomy.
CREATE TYPE "ReportTargetType" AS ENUM ('STOCK', 'COMMENT', 'USER');
CREATE TYPE "ReportReason" AS ENUM (
  'HATE_SPEECH',
  'SEXUAL_CONTENT',
  'TARGETED_HARASSMENT',
  'REAL_PERSON_NONFAMOUS',
  'SPAM',
  'OTHER'
);
CREATE TYPE "ReportStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'DUPLICATE');

-- AlterEnum: settlement Trade rows from admin force-delete actions.
ALTER TYPE "TradeType" ADD VALUE 'FORCE_LIQUIDATION';

-- AlterTable User: write-ban window + system-account marker + indexes.
ALTER TABLE "User"
  ADD COLUMN "activeBanUntil" TIMESTAMP(3),
  ADD COLUMN "systemAccount"  BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "User_activeBanUntil_idx" ON "User"("activeBanUntil");
CREATE INDEX "User_systemAccount_idx"  ON "User"("systemAccount");

-- AlterTable Stock: force-action fields. forceDeletedAt is the soft-delete
-- gate for every user-facing query.
ALTER TABLE "Stock"
  ADD COLUMN "forceDeletedAt" TIMESTAMP(3),
  ADD COLUMN "forceRenamedAt" TIMESTAMP(3),
  ADD COLUMN "originalTicker" TEXT,
  ADD COLUMN "originalName"   TEXT;

CREATE INDEX "Stock_forceDeletedAt_idx" ON "Stock"("forceDeletedAt");

-- AlterTable ModerationReport: swap the stringly-typed columns for proper
-- enums and add the reviewer fields. The table is empty in every
-- environment (no admin UI ever wrote to it), so DROP+ADD is safe — no
-- data to preserve.
DROP INDEX "ModerationReport_status_createdAt_idx";
DROP INDEX "ModerationReport_targetType_targetId_idx";

ALTER TABLE "ModerationReport"
  DROP COLUMN "status",
  DROP COLUMN "reason",
  DROP COLUMN "targetType",
  DROP COLUMN "resolvedAt";

ALTER TABLE "ModerationReport"
  ADD COLUMN "status"       "ReportStatus"     NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "reason"       "ReportReason"     NOT NULL,
  ADD COLUMN "targetType"   "ReportTargetType" NOT NULL,
  ADD COLUMN "detail"       TEXT,
  ADD COLUMN "reviewedAt"   TIMESTAMP(3),
  ADD COLUMN "reviewedById" TEXT;

CREATE INDEX "ModerationReport_status_createdAt_idx"     ON "ModerationReport"("status", "createdAt");
CREATE INDEX "ModerationReport_targetType_targetId_idx"  ON "ModerationReport"("targetType", "targetId");
CREATE INDEX "ModerationReport_reporterId_idx"           ON "ModerationReport"("reporterId");
CREATE INDEX "ModerationReport_reviewedById_idx"         ON "ModerationReport"("reviewedById");

ALTER TABLE "ModerationReport"
  ADD CONSTRAINT "ModerationReport_reviewedById_fkey"
    FOREIGN KEY ("reviewedById") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable UserStrike: per-strike audit row. Active-strike count is
-- `count where (expiresAt IS NULL OR expiresAt > now())`. User.strikes
-- is the denorm cache.
CREATE TABLE "UserStrike" (
    "id"          TEXT          NOT NULL,
    "userId"      TEXT          NOT NULL,
    "reason"      TEXT          NOT NULL,
    "evidence"    TEXT,
    "level"       INTEGER       NOT NULL,
    "appliedById" TEXT          NOT NULL,
    "expiresAt"   TIMESTAMP(3),
    "createdAt"   TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserStrike_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "UserStrike_userId_createdAt_idx" ON "UserStrike"("userId", "createdAt");
CREATE INDEX "UserStrike_expiresAt_idx"         ON "UserStrike"("expiresAt");

ALTER TABLE "UserStrike"
  ADD CONSTRAINT "UserStrike_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserStrike"
  ADD CONSTRAINT "UserStrike_appliedById_fkey"
    FOREIGN KEY ("appliedById") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- Seed the system user. Idempotent via username UNIQUE — re-running this
-- migration on a populated DB no-ops the INSERT. Cuid hardcoded so any
-- audit row referencing the system user is consistent across environments.
INSERT INTO "User" (
    "id",
    "username",
    "referralCode",
    "cashBalance",
    "isAdmin",
    "systemAccount",
    "createdAt"
)
VALUES (
    'sw_system_user_0001',
    'system',
    'SYSTEM00',
    0,
    true,
    true,
    CURRENT_TIMESTAMP
)
ON CONFLICT ("username") DO NOTHING;
