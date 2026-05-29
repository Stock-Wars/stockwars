-- Phase 7 follow-on: drop the SpendingLedger table.
--
-- Background: the ledger powered the rolling $100 / 30-day spending cap
-- introduced in Phase 7 chunk 2. The cap was removed (per product
-- direction — the responsible-monetization story shifts to other levers
-- like badges + receipts), and the ledger had no other consumers.
-- Purchase rows already record every USD-charged event, so dropping the
-- ledger doesn't lose audit data.
--
-- The drop cascades from User via FK; no manual delete needed.

DROP TABLE "SpendingLedger";
