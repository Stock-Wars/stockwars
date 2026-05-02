-- Phase 5: REFERRAL_PAID notification kind + per-kind preference toggle.
-- Fired from maybePayReferralBonus() the first time a referred user
-- completes their first trade.

-- AlterEnum
ALTER TYPE "NotificationKind" ADD VALUE 'REFERRAL_PAID';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "notifyReferralPayouts" BOOLEAN NOT NULL DEFAULT true;
