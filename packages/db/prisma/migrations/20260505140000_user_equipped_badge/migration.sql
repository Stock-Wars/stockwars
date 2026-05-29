-- Phase 7 follow-on: User.equippedBadge — the prestige tier the user
-- chose to display next to their username everywhere. Nullable: when
-- null, surfaces auto-fall back to the user's highest live tier (so
-- new users who earn Bronze just see it appear without needing to
-- "equip" anything).
--
-- Validated server-side: setEquippedBadge() rejects setting a tier
-- the user doesn't own. A read-time check also exists — if the
-- equipped tier somehow drifts out of the live set (e.g. Mythic was
-- transferred away), the effective-badge derivation falls back to
-- the next-best live tier rather than rendering a tier the user
-- doesn't actually have.

ALTER TABLE "User" ADD COLUMN "equippedBadge" "PrestigeTier";
