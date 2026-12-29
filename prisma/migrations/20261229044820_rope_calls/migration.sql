-- CreateTable
CREATE TABLE "RopeCall" (
    "id" TEXT NOT NULL,
    "mountain" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "madeOn" TEXT NOT NULL,
    "chance" DOUBLE PRECISION NOT NULL,
    "rawChance" DOUBLE PRECISION NOT NULL,
    "model" INTEGER NOT NULL,
    "closedRuns" INTEGER NOT NULL,
    "expected" INTEGER NOT NULL,
    "snowIn" DOUBLE PRECISION NOT NULL,
    "stormIn" DOUBLE PRECISION NOT NULL,
    "gustMph" DOUBLE PRECISION NOT NULL,
    "opened" BOOLEAN,
    "openedRuns" INTEGER,
    "settledAt" TIMESTAMP(3),

    CONSTRAINT "RopeCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RunWatch" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mountain" TEXT NOT NULL,
    "run" TEXT NOT NULL,
    "depthIn" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RunWatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RunWatchCall" (
    "id" TEXT NOT NULL,
    "watchId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "depthIn" INTEGER NOT NULL,
    "snowIn" DOUBLE PRECISION NOT NULL,
    "gustMph" DOUBLE PRECISION NOT NULL,
    "opened" BOOLEAN,

    CONSTRAINT "RunWatchCall_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RopeCall_mountain_madeOn_idx" ON "RopeCall"("mountain", "madeOn");

-- CreateIndex
CREATE INDEX "RopeCall_settledAt_idx" ON "RopeCall"("settledAt");

-- CreateIndex
CREATE UNIQUE INDEX "RopeCall_mountain_area_date_madeOn_key" ON "RopeCall"("mountain", "area", "date", "madeOn");

-- CreateIndex
CREATE UNIQUE INDEX "RunWatch_userId_mountain_run_key" ON "RunWatch"("userId", "mountain", "run");

-- CreateIndex
CREATE UNIQUE INDEX "RunWatchCall_watchId_date_key" ON "RunWatchCall"("watchId", "date");

-- AddForeignKey
ALTER TABLE "RunWatch" ADD CONSTRAINT "RunWatch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RunWatchCall" ADD CONSTRAINT "RunWatchCall_watchId_fkey" FOREIGN KEY ("watchId") REFERENCES "RunWatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
