-- Phase 7 follow-on (May 2026): VIP image uploads.
--
-- Adds two URL columns:
--   * User.profileImageUrl  — VIP-uploaded avatar image. When set, the
--     profile circle renders this instead of the lime-tinted initial
--     letter. Survives cancellation (same persistence rationale as
--     Stock.isVerified — punishing the user for a payment lapse on a
--     cosmetic they already configured feels bad).
--
--   * Stock.customImageUrl  — VIP-uploaded stock tile. When set, the
--     stock card uses this instead of the auto-generated tile. Survives
--     cancellation per the same precedent set by customColorPrimary +
--     customGlyphId on this same model.
--
-- Both are plain Text (Vercel Blob URLs are short — ~150 chars). No
-- size limits at the column level; size enforcement happens in the
-- upload route before the URL is persisted. Null = "no image set, fall
-- back to default render."

ALTER TABLE "User"  ADD COLUMN "profileImageUrl" TEXT;
ALTER TABLE "Stock" ADD COLUMN "customImageUrl"  TEXT;
