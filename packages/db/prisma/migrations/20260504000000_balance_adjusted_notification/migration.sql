-- Phase 6 follow-up: admin balance adjustments fire a bell row to
-- the recipient. Preview carries the signed amount + admin reason
-- so the user sees why their cash moved. Honors
-- `notifyAdminActions`.

ALTER TYPE "NotificationKind" ADD VALUE 'BALANCE_ADJUSTED';
