-- CreateTable
CREATE TABLE "RopeReport" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mountain" TEXT NOT NULL,
    "run" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RopeReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RopeReport_mountain_createdAt_idx" ON "RopeReport"("mountain", "createdAt");

-- CreateIndex
CREATE INDEX "RopeReport_userId_idx" ON "RopeReport"("userId");

-- AddForeignKey
ALTER TABLE "RopeReport" ADD CONSTRAINT "RopeReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
