-- Phase 6 follow-up: read-only admin role. Watchers can see every
-- /admin page but cannot perform any mutating action. The split is
-- enforced in middleware: `requireAdminRead` accepts isAdmin OR
-- isWatcher; `requireAdminWrite` only accepts isAdmin. Two booleans
-- (rather than an enum) keeps the existing isAdmin check sites
-- unchanged — adding watcher is purely additive.

ALTER TABLE "User"
  ADD COLUMN "isWatcher" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "User_isWatcher_idx" ON "User"("isWatcher");
