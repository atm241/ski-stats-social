-- CreateTable
CREATE TABLE "WatchPairing" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "secretHash" TEXT NOT NULL,
    "userId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WatchPairing_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WatchPairing_code_key" ON "WatchPairing"("code");

-- CreateIndex
CREATE UNIQUE INDEX "WatchPairing_secretHash_key" ON "WatchPairing"("secretHash");

-- CreateIndex
CREATE INDEX "WatchPairing_expiresAt_idx" ON "WatchPairing"("expiresAt");

-- AddForeignKey
ALTER TABLE "WatchPairing" ADD CONSTRAINT "WatchPairing_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
