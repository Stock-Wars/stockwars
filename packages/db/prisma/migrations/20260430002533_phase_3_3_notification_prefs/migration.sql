-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationKind" ADD VALUE 'BUY_ON_YOUR_STOCK';
ALTER TYPE "NotificationKind" ADD VALUE 'SELL_ON_YOUR_STOCK';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "notificationsEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notifyBuysOfYourStock" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notifyCommentsOnHeldStock" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notifyReactionsOnYourComment" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notifyRepliesToYourComment" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notifySellsOfYourStock" BOOLEAN NOT NULL DEFAULT true;
