-- CreateEnum
CREATE TYPE "LeaderboardCategory" AS ENUM ('TOP_TRADERS_WEEKLY', 'TOP_CREATORS_WEEKLY', 'TOP_STOCKS_WEEKLY');

-- AlterTable
ALTER TABLE "Holding" ADD COLUMN     "costBasisCents" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "firstLeaderboardAppearanceAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "RealizedPnl" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "stockId" TEXT NOT NULL,
    "amountCents" BIGINT NOT NULL,
    "weekStart" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RealizedPnl_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockTradeWindow" (
    "id" TEXT NOT NULL,
    "stockId" TEXT NOT NULL,
    "hourBucket" TIMESTAMP(3) NOT NULL,
    "cashFlowCents" BIGINT NOT NULL DEFAULT 0,
    "tradeCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "StockTradeWindow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WeeklyLeaderboardSnapshot" (
    "id" TEXT NOT NULL,
    "weekStart" TIMESTAMP(3) NOT NULL,
    "weekEnd" TIMESTAMP(3) NOT NULL,
    "category" "LeaderboardCategory" NOT NULL,
    "entries" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WeeklyLeaderboardSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RealizedPnl_userId_weekStart_idx" ON "RealizedPnl"("userId", "weekStart");

-- CreateIndex
CREATE INDEX "RealizedPnl_weekStart_idx" ON "RealizedPnl"("weekStart");

-- CreateIndex
CREATE INDEX "StockTradeWindow_hourBucket_idx" ON "StockTradeWindow"("hourBucket");

-- CreateIndex
CREATE INDEX "StockTradeWindow_stockId_hourBucket_idx" ON "StockTradeWindow"("stockId", "hourBucket");

-- CreateIndex
CREATE UNIQUE INDEX "StockTradeWindow_stockId_hourBucket_key" ON "StockTradeWindow"("stockId", "hourBucket");

-- CreateIndex
CREATE INDEX "WeeklyLeaderboardSnapshot_category_weekStart_idx" ON "WeeklyLeaderboardSnapshot"("category", "weekStart");

-- CreateIndex
CREATE UNIQUE INDEX "WeeklyLeaderboardSnapshot_weekStart_category_key" ON "WeeklyLeaderboardSnapshot"("weekStart", "category");

-- AddForeignKey
ALTER TABLE "RealizedPnl" ADD CONSTRAINT "RealizedPnl_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RealizedPnl" ADD CONSTRAINT "RealizedPnl_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockTradeWindow" ADD CONSTRAINT "StockTradeWindow_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill costBasisCents for pre-Phase-4 holdings.
--
-- KNOWN APPROXIMATION: this seeds costBasisCents to totalCashSpentCents
-- (which excludes fees) instead of the true fee-inclusive cost basis we
-- couldn't reconstruct without replaying the full Trade audit log per
-- holding. The error is bounded by the cumulative trading fees the
-- user paid across the lifetime of those held shares — at the
-- teen-game scale we're at, that's small. The alternative was leaving
-- pre-existing holdings at 0n, which would print phantom 100% profit
-- on the first sell and was clearly worse. New buys after this
-- migration accumulate fee-inclusive cost basis correctly.
UPDATE "Holding" SET "costBasisCents" = "totalCashSpentCents" WHERE "costBasisCents" = 0;
