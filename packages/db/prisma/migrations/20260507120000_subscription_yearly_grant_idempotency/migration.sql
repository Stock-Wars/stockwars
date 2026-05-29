-- Phase 7 follow-on: idempotency anchor for the +365 cumulativeVipDays grant
-- that fires when a user buys / renews VIP_YEARLY.
--
-- Background: the grant lived inline as `cumulativeVipDays += 365` in two
-- webhook paths (checkout.session.completed for first checkout, invoice.paid
-- for yearly renewals). The post-checkout result endpoint also needed to
-- apply it as a self-heal when the webhook hasn't landed yet — but a naive
-- "increment on every call" pattern would double-credit if both the result
-- endpoint AND the webhook ran for the same period.
--
-- Fix: store the Stripe `current_period_start` we last granted for. The
-- conditional-update helper compares-and-swaps: only the first writer to
-- claim a given period start applies the +365.
--   * Initial yearly checkout  → lastYearlyGrantPeriodStart goes from null
--                                 to the new period start, +365 applied.
--   * Same-period second call  → CAS fails, no double-credit.
--   * Yearly renewal           → period start advances, CAS succeeds,
--                                 +365 applied.
--
-- Backfill: existing yearly subscribers — leave as null. A re-grant on
-- next renewal isn't a problem (they'd get an extra +365 once, which is
-- a friendly side effect for early users; we have ~zero of them in prod
-- right now anyway).

ALTER TABLE "Subscription"
  ADD COLUMN "lastYearlyGrantPeriodStart" TIMESTAMP(3);
