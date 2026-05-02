-- CreateTable
CREATE TABLE "UserNetWorthSnapshot" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "weekStart" TIMESTAMP(3) NOT NULL,
    "netWorthCents" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserNetWorthSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UserNetWorthSnapshot_weekStart_idx" ON "UserNetWorthSnapshot"("weekStart");

-- CreateIndex
CREATE UNIQUE INDEX "UserNetWorthSnapshot_userId_weekStart_key" ON "UserNetWorthSnapshot"("userId", "weekStart");

-- AddForeignKey
ALTER TABLE "UserNetWorthSnapshot" ADD CONSTRAINT "UserNetWorthSnapshot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
