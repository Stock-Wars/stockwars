-- Phase 7 follow-on: bell-notification for completed purchases (currency packs
-- + VIP first invoice + VIP renewals). Receipt emails are the existing surface
-- (Chunk 2); this kind drives the in-app bell row.
--
-- Single kind for all three flows — preview text carries the specifics
-- ("$30,000 cash credited" / "Welcome to VIP" / "VIP renewed"). Splitting into
-- three separate kinds would inflate the enum without giving us anything the
-- preview can't already convey.

ALTER TYPE "NotificationKind" ADD VALUE 'PURCHASE_COMPLETED';
