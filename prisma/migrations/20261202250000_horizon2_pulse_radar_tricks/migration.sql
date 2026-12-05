-- Horizon 2: 48h Snow Pulses, 3D Freeride Line Cards, Semantic Crew Radar, and Measured IMU Tricks

ALTER TABLE "SkiDay" ADD COLUMN "tricks" TEXT;

CREATE TABLE "ConditionPulse" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mountain" TEXT NOT NULL,
    "zone" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lon" DOUBLE PRECISION NOT NULL,
    "tag" TEXT NOT NULL,
    "snowDepthCm" INTEGER,
    "notes" TEXT,
    "visibility" TEXT NOT NULL DEFAULT 'public',
    "verifiedOnSnow" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConditionPulse_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LineCard" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mountain" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "trailRef" TEXT,
    "lat" DOUBLE PRECISION NOT NULL,
    "lon" DOUBLE PRECISION NOT NULL,
    "maxPitchDeg" INTEGER NOT NULL,
    "avgPitchDeg" INTEGER NOT NULL,
    "verticalM" INTEGER NOT NULL,
    "aspect" TEXT NOT NULL,
    "visibility" TEXT NOT NULL DEFAULT 'public',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LineCard_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CrewSession" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "hostId" TEXT NOT NULL,
    "mountain" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrewSession_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CrewPing" (
    "sessionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lon" DOUBLE PRECISION NOT NULL,
    "eleM" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "speedMps" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "statusText" TEXT NOT NULL,
    "trailName" TEXT,
    "progressPct" INTEGER,
    "etaMin" INTEGER,
    "shout" TEXT,
    "shoutAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrewPing_pkey" PRIMARY KEY ("sessionId","userId")
);

CREATE INDEX "ConditionPulse_mountain_expiresAt_idx" ON "ConditionPulse"("mountain", "expiresAt");
CREATE INDEX "ConditionPulse_userId_idx" ON "ConditionPulse"("userId");

CREATE INDEX "LineCard_mountain_visibility_idx" ON "LineCard"("mountain", "visibility");
CREATE INDEX "LineCard_userId_idx" ON "LineCard"("userId");

CREATE UNIQUE INDEX "CrewSession_code_key" ON "CrewSession"("code");
CREATE INDEX "CrewSession_mountain_expiresAt_idx" ON "CrewSession"("mountain", "expiresAt");

CREATE INDEX "CrewPing_sessionId_updatedAt_idx" ON "CrewPing"("sessionId", "updatedAt");

ALTER TABLE "ConditionPulse" ADD CONSTRAINT "ConditionPulse_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LineCard" ADD CONSTRAINT "LineCard_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CrewSession" ADD CONSTRAINT "CrewSession_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CrewPing" ADD CONSTRAINT "CrewPing_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "CrewSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CrewPing" ADD CONSTRAINT "CrewPing_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
