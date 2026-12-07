-- AlterTable
ALTER TABLE "SkiDay" ADD COLUMN "caption" TEXT;

-- CreateTable
CREATE TABLE "DayPhoto" (
    "id" TEXT NOT NULL,
    "dayId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "bytes" BYTEA NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DayPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DayPhoto_dayId_createdAt_idx" ON "DayPhoto"("dayId", "createdAt");

-- CreateIndex
CREATE INDEX "DayPhoto_userId_idx" ON "DayPhoto"("userId");

-- AddForeignKey
ALTER TABLE "DayPhoto" ADD CONSTRAINT "DayPhoto_dayId_fkey" FOREIGN KEY ("dayId") REFERENCES "SkiDay"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DayPhoto" ADD CONSTRAINT "DayPhoto_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
