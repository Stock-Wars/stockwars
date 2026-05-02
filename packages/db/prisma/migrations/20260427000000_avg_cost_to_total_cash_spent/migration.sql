-- Phase 2.6 Fix 1: stop storing derived per-share prices as state.
-- - Holding.avgBuyPriceCents (cents) was rounding wrong on sub-dollar stocks
--   and producing visibly broken P/L. Replace with totalCashSpentCents — the
--   primitive — and compute avg cost at display time.
-- - Stock.allTimeHighCents (a price) was the same problem and also got stuck
--   at zero/penny values that didn't track the real high. Replace with
--   maxCashInCents (the cashIn high-water mark) and derive ATH on read.
--
-- Order matters: ADD with provisional default → BACKFILL → DROP default →
-- DROP old columns. Defaults exist only so the ADD COLUMN can land on a
-- non-empty table; we strip them after backfill so future inserts must
-- supply totalCashSpentCents explicitly.

-- Holding.totalCashSpentCents
ALTER TABLE "Holding" ADD COLUMN "totalCashSpentCents" BIGINT NOT NULL DEFAULT 0;
UPDATE "Holding" SET "totalCashSpentCents" = "shares" * "avgBuyPriceCents";
ALTER TABLE "Holding" ALTER COLUMN "totalCashSpentCents" DROP DEFAULT;
ALTER TABLE "Holding" DROP COLUMN "avgBuyPriceCents";

-- Stock.maxCashInCents
-- Old allTimeHighCents was a per-share PRICE, not a cashIn level — the inverse
-- (cashIn from price) is messy and lossy. The Phase 2.6 spec sanctions seeding
-- with current cashIn for dev data; that's correct as a lower bound (the curve
-- never goes below current cashIn at this moment, and historical peaks will
-- re-establish themselves on the next buy that crosses them).
ALTER TABLE "Stock" ADD COLUMN "maxCashInCents" BIGINT NOT NULL DEFAULT 0;
UPDATE "Stock" SET "maxCashInCents" = "cashIn";
ALTER TABLE "Stock" ALTER COLUMN "maxCashInCents" DROP DEFAULT;
ALTER TABLE "Stock" DROP COLUMN "allTimeHighCents";
