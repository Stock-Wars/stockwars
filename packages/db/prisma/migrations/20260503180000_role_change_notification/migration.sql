-- Phase 6 follow-up: notify the user when their admin role is
-- changed (promoted to ADMIN, promoted to WATCHER, or stripped of
-- both back to NONE). Honors `notifyAdminActions` like the other
-- admin-action kinds.

ALTER TYPE "NotificationKind" ADD VALUE 'ROLE_CHANGED';
