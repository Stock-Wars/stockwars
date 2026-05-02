-- AlterEnum
ALTER TYPE "NotificationKind" ADD VALUE 'LIKE_ON_YOUR_STOCK';

-- AlterTable
ALTER TABLE "Stock" ADD COLUMN     "likeCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "viewerCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "notifyLikesOnYourStock" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "StockLike" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "stockId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockLike_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockView" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "stockId" TEXT NOT NULL,
    "lastViewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockView_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StockLike_stockId_idx" ON "StockLike"("stockId");

-- CreateIndex
CREATE INDEX "StockLike_userId_idx" ON "StockLike"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "StockLike_userId_stockId_key" ON "StockLike"("userId", "stockId");

-- CreateIndex
CREATE INDEX "StockView_stockId_idx" ON "StockView"("stockId");

-- CreateIndex
CREATE INDEX "StockView_userId_idx" ON "StockView"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "StockView_userId_stockId_key" ON "StockView"("userId", "stockId");

-- AddForeignKey
ALTER TABLE "StockLike" ADD CONSTRAINT "StockLike_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockLike" ADD CONSTRAINT "StockLike_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockView" ADD CONSTRAINT "StockView_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockView" ADD CONSTRAINT "StockView_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock"("id") ON DELETE CASCADE ON UPDATE CASCADE;
