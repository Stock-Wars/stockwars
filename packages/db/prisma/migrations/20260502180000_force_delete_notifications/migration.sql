-- Phase 6 follow-up: notify holders + the creator when a stock is
-- force-deleted by an admin. Holders need to know their position
-- was settled (and for how much); the creator needs to know whether
-- their $1,000 fee was refunded. One new NotificationKind covers
-- both — the recipient role + the cents amount go in the
-- denormalized `preview` line.

-- AlterEnum: new admin-action notification.
ALTER TYPE "NotificationKind" ADD VALUE 'STOCK_FORCE_DELETED';

-- AlterTable: per-recipient opt-out for admin actions. Default ON
-- because force-delete refunds are real money movements; muting them
-- by default would silence the only signal the user gets. Sits next
-- to the existing per-kind toggles on the User model.
ALTER TABLE "User"
  ADD COLUMN "notifyAdminActions" BOOLEAN NOT NULL DEFAULT true;
