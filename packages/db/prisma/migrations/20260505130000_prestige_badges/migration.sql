-- Phase 7 follow-on: prestige badge ladder.
--
-- Five tiers (Bronze / Silver / Gold / Platinum / Mythic), each
-- earnable via two paths (paid + grind). Bronze through Platinum
-- persist forever once earned; Mythic is a current-state crown that
-- transfers continuously to the all-time net-worth #1.
--
-- New tables:
--   * UserBadge: one row per (user, tier). Unique constraint enforces
--     no duplicates; re-earning Mythic clears revokedAt instead of
--     inserting a new row.
--   * Two enums: PrestigeTier + BadgeEarnSource (PAID / GRIND / HYBRID).
--
-- New User columns:
--   * cumulativeVipDays — total days of active VIP, drives Gold (90)
--     and Platinum (365) paid paths.
--   * vipDaysLastIncrementedAt — daily-job idempotency marker.
--   * peakNetWorthCents — sticky high-water mark for grind paths.
--
-- New NotificationKind enum value: BADGE_EARNED.

CREATE TYPE "PrestigeTier" AS ENUM ('BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'MYTHIC');
CREATE TYPE "BadgeEarnSource" AS ENUM ('PAID', 'GRIND', 'HYBRID');

ALTER TYPE "NotificationKind" ADD VALUE 'BADGE_EARNED';

ALTER TABLE "User"
  ADD COLUMN "cumulativeVipDays"        INTEGER      NOT NULL DEFAULT 0,
  ADD COLUMN "vipDaysLastIncrementedAt" TIMESTAMP(3),
  ADD COLUMN "peakNetWorthCents"        BIGINT       NOT NULL DEFAULT 0;

CREATE TABLE "UserBadge" (
    "id"        TEXT              NOT NULL,
    "userId"    TEXT              NOT NULL,
    "tier"      "PrestigeTier"    NOT NULL,
    "earnedVia" "BadgeEarnSource" NOT NULL,
    "earnedAt"  TIMESTAMP(3)      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "UserBadge_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "UserBadge_userId_tier_key" ON "UserBadge"("userId", "tier");
CREATE INDEX        "UserBadge_tier_revokedAt_idx" ON "UserBadge"("tier", "revokedAt");
CREATE INDEX        "UserBadge_userId_idx"         ON "UserBadge"("userId");

ALTER TABLE "UserBadge"
  ADD CONSTRAINT "UserBadge_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
