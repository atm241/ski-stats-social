-- Horizon 3: Custom 3D Skier/Snowboarder Fit (User.kit) & 3D Backcountry Tour Plans (TourPlan)

ALTER TABLE "User" ADD COLUMN "kit" TEXT;

CREATE TABLE "TourPlan" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mountain" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "notes" TEXT,
    "visibility" TEXT NOT NULL DEFAULT 'private',
    "waypoints" TEXT NOT NULL,
    "distanceM" DOUBLE PRECISION NOT NULL,
    "gainM" DOUBLE PRECISION NOT NULL,
    "dropM" DOUBLE PRECISION NOT NULL,
    "maxPitchDeg" INTEGER NOT NULL,
    "avgPitchDeg" INTEGER NOT NULL,
    "aspect" TEXT NOT NULL,
    "avyExposurePct" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TourPlan_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TourPlan_mountain_visibility_idx" ON "TourPlan"("mountain", "visibility");
CREATE INDEX "TourPlan_userId_idx" ON "TourPlan"("userId");

ALTER TABLE "TourPlan" ADD CONSTRAINT "TourPlan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
