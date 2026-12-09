-- CreateTable
CREATE TABLE "DayLike" (
    "userId" TEXT NOT NULL,
    "dayId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DayLike_pkey" PRIMARY KEY ("userId","dayId")
);

-- CreateIndex
CREATE INDEX "DayLike_dayId_idx" ON "DayLike"("dayId");

-- AddForeignKey
ALTER TABLE "DayLike" ADD CONSTRAINT "DayLike_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DayLike" ADD CONSTRAINT "DayLike_dayId_fkey" FOREIGN KEY ("dayId") REFERENCES "SkiDay"("id") ON DELETE CASCADE ON UPDATE CASCADE;
