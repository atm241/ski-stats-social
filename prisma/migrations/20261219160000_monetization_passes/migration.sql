-- AlterTable
ALTER TABLE "User" ADD COLUMN "planTier" TEXT NOT NULL DEFAULT 'free',
ADD COLUMN "planExpiresAt" TIMESTAMP(3),
ADD COLUMN "founderNumber" INTEGER,
ADD COLUMN "stripeCustomerId" TEXT;

-- AlterTable
ALTER TABLE "GearItem" ADD COLUMN "productUrl" TEXT;

-- CreateTable
CREATE TABLE "PassInterest" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "email" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "dayId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PassInterest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_founderNumber_key" ON "User"("founderNumber");

-- CreateIndex
CREATE UNIQUE INDEX "User_stripeCustomerId_key" ON "User"("stripeCustomerId");

-- CreateIndex
CREATE INDEX "PassInterest_kind_createdAt_idx" ON "PassInterest"("kind", "createdAt");

-- CreateIndex
CREATE INDEX "PassInterest_userId_idx" ON "PassInterest"("userId");

-- AddForeignKey
ALTER TABLE "PassInterest" ADD CONSTRAINT "PassInterest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
