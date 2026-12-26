-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "action" TEXT,
ADD COLUMN     "detail" TEXT;

-- CreateTable
CREATE TABLE "RunStatus" (
    "mountain" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "run" TEXT NOT NULL,
    "difficulty" TEXT,
    "open" BOOLEAN NOT NULL,
    "since" TIMESTAMP(3) NOT NULL,
    "sinceKnown" BOOLEAN NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RunStatus_pkey" PRIMARY KEY ("mountain","area","run")
);

-- CreateTable
CREATE TABLE "RunOpening" (
    "id" TEXT NOT NULL,
    "mountain" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "run" TEXT NOT NULL,
    "difficulty" TEXT,
    "closedAt" TIMESTAMP(3) NOT NULL,
    "closedKnown" BOOLEAN NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL,
    "snowIn" DOUBLE PRECISION,
    "handledAt" TIMESTAMP(3),

    CONSTRAINT "RunOpening_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RunOpening_mountain_openedAt_idx" ON "RunOpening"("mountain", "openedAt");
