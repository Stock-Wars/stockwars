-- AlterTable
ALTER TABLE "User" ADD COLUMN     "claimPromptDismissedCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "claimPromptLastShownAt" TIMESTAMP(3),
ADD COLUMN     "cosmeticUnlockedAt" TIMESTAMP(3),
ADD COLUMN     "engagementMilestones" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "firstSessionAt" TIMESTAMP(3),
ADD COLUMN     "lastSessionAt" TIMESTAMP(3);
