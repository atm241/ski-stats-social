-- CreateTable
CREATE TABLE "DayRecording" (
    "dayId" TEXT NOT NULL,
    "points" BYTEA NOT NULL,

    CONSTRAINT "DayRecording_pkey" PRIMARY KEY ("dayId")
);

-- AddForeignKey
ALTER TABLE "DayRecording" ADD CONSTRAINT "DayRecording_dayId_fkey" FOREIGN KEY ("dayId") REFERENCES "SkiDay"("id") ON DELETE CASCADE ON UPDATE CASCADE;
