-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationKind" ADD VALUE 'LEADERBOARD_RANK_TRADER';
ALTER TYPE "NotificationKind" ADD VALUE 'LEADERBOARD_RANK_CREATOR';
ALTER TYPE "NotificationKind" ADD VALUE 'LEADERBOARD_RANK_STOCK';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "notifyLeaderboardAppearances" BOOLEAN NOT NULL DEFAULT true;
