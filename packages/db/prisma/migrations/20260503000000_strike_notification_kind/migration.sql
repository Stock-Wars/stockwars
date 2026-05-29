-- Phase 6 follow-up: surface strikes in the bell. Strike issuance was
-- previously logged-only (ModLog row); the user got no in-app pulse
-- until they noticed they couldn't trade/comment. One new
-- NotificationKind covers all three strike levels — the level + reason
-- + expiry render in the preview line.

ALTER TYPE "NotificationKind" ADD VALUE 'STRIKE_ISSUED';
