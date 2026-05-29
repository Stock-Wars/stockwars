-- Phase 6 follow-up: notify the creator + every current holder when an
-- admin force-renames a stock. The bell row carries the old → new
-- ticker + reason so users aren't surprised by a position they hold
-- showing under a different name. Honors `notifyAdminActions` like
-- the other admin-action kinds.

ALTER TYPE "NotificationKind" ADD VALUE 'STOCK_FORCE_RENAMED';
