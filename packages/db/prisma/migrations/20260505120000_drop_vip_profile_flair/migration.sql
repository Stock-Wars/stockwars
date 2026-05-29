-- Phase 7 follow-on: drop the User.vipProfileFlairId column.
--
-- Background: profile flair was the curated-glyph cosmetic introduced in
-- Phase 7 chunk 4. The prestige badge system (Bronze / Silver / Gold /
-- Platinum / Mythic) replaces it — same render position next to the
-- username, richer semantics, paid-and-grind dual paths. Half-removed
-- features are worse than fully removed, so the column goes too.

ALTER TABLE "User" DROP COLUMN "vipProfileFlairId";
