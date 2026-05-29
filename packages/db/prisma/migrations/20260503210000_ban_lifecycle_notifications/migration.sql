-- Phase 6.6: ban-lifecycle notifications. The user gets a bell row
-- when an admin applies / clears a comment ban, and when their
-- Strike-2 timed ban auto-expires. Honor `notifyAdminActions`.

ALTER TYPE "NotificationKind" ADD VALUE 'COMMENT_BANNED';
ALTER TYPE "NotificationKind" ADD VALUE 'COMMENT_UNBANNED';
ALTER TYPE "NotificationKind" ADD VALUE 'STRIKE_EXPIRED';
