-- AlterTable
ALTER TABLE "LiftRide" ADD COLUMN     "dayType" TEXT,
ADD COLUMN     "waitS" INTEGER;

-- CreateTable
CREATE TABLE "DayCompanion" (
    "dayId" TEXT NOT NULL,
    "companionDayId" TEXT NOT NULL,
    "companionUserId" TEXT NOT NULL,
    "lifts" INTEGER NOT NULL,
    "runs" INTEGER NOT NULL,
    "sharedS" INTEGER NOT NULL,

    CONSTRAINT "DayCompanion_pkey" PRIMARY KEY ("dayId","companionDayId")
);

-- CreateIndex
CREATE INDEX "DayCompanion_dayId_companionUserId_idx" ON "DayCompanion"("dayId", "companionUserId");

-- CreateIndex
CREATE INDEX "DayCompanion_companionDayId_idx" ON "DayCompanion"("companionDayId");

-- CreateIndex
CREATE INDEX "LiftRide_mountain_lift_dayType_idx" ON "LiftRide"("mountain", "lift", "dayType");

-- CreateIndex
CREATE INDEX "SkiDay_resortName_seasonKey_flagged_idx" ON "SkiDay"("resortName", "seasonKey", "flagged");

-- AddForeignKey
ALTER TABLE "DayCompanion" ADD CONSTRAINT "DayCompanion_dayId_fkey" FOREIGN KEY ("dayId") REFERENCES "SkiDay"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DayCompanion" ADD CONSTRAINT "DayCompanion_companionDayId_fkey" FOREIGN KEY ("companionDayId") REFERENCES "SkiDay"("id") ON DELETE CASCADE ON UPDATE CASCADE;
