-- Phase 2.6 reset: soft-delete column distinct from isBanned. When a user
-- self-deletes, /api/me/delete sets isDeleted=true, nulls out email, and
-- rewrites username to a tombstone so both slots free up for reuse.
ALTER TABLE "User" ADD COLUMN "isDeleted" BOOLEAN NOT NULL DEFAULT false;
