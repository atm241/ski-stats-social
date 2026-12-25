-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "bestDate" TEXT,
ADD COLUMN     "mountain" TEXT,
ADD COLUMN     "snowIn" DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "FavoriteMountain" (
    "userId" TEXT NOT NULL,
    "mountain" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FavoriteMountain_pkey" PRIMARY KEY ("userId","mountain")
);

-- AddForeignKey
ALTER TABLE "FavoriteMountain" ADD CONSTRAINT "FavoriteMountain_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
