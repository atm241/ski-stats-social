-- Horizon 5: Crew Season Challenges + 3D Trail-Map Story Pins

CREATE TABLE "Challenge" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "metric" TEXT NOT NULL DEFAULT 'vertical',
    "target" INTEGER NOT NULL,
    "seasonKey" TEXT NOT NULL,
    "mountainSlug" TEXT,
    "startDate" TEXT,
    "endDate" TEXT,
    "visibility" TEXT NOT NULL DEFAULT 'public',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Challenge_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ChallengeMember" (
    "challengeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChallengeMember_pkey" PRIMARY KEY ("challengeId","userId")
);

CREATE TABLE "MountainStoryPin" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mountain" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "category" TEXT NOT NULL DEFAULT 'viewpoint',
    "lat" DOUBLE PRECISION NOT NULL,
    "lon" DOUBLE PRECISION NOT NULL,
    "eleM" INTEGER,
    "visibility" TEXT NOT NULL DEFAULT 'public',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MountainStoryPin_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Challenge_code_key" ON "Challenge"("code");
CREATE INDEX "Challenge_seasonKey_visibility_idx" ON "Challenge"("seasonKey", "visibility");
CREATE INDEX "Challenge_creatorId_idx" ON "Challenge"("creatorId");
CREATE INDEX "ChallengeMember_userId_idx" ON "ChallengeMember"("userId");
CREATE INDEX "MountainStoryPin_mountain_visibility_idx" ON "MountainStoryPin"("mountain", "visibility");
CREATE INDEX "MountainStoryPin_userId_idx" ON "MountainStoryPin"("userId");

ALTER TABLE "Challenge" ADD CONSTRAINT "Challenge_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChallengeMember" ADD CONSTRAINT "ChallengeMember_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "Challenge"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChallengeMember" ADD CONSTRAINT "ChallengeMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MountainStoryPin" ADD CONSTRAINT "MountainStoryPin_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
