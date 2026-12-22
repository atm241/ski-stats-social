-- AlterTable
ALTER TABLE "User" ADD COLUMN "suspendedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ContentReport" ADD COLUMN "targetUserId" TEXT,
ADD COLUMN "snapshot" TEXT,
ADD COLUMN "resolution" TEXT,
ADD COLUMN "resolvedAt" TIMESTAMP(3);

-- Reports filed before this stored a username for people and didn't say whose content it was.
UPDATE "ContentReport" r SET "targetId" = u."id", "targetUserId" = u."id" FROM "User" u WHERE r."targetType" = 'user' AND r."targetId" = u."username";
UPDATE "ContentReport" r SET "targetUserId" = d."userId", "snapshot" = d."caption" FROM "SkiDay" d WHERE r."targetType" = 'day' AND r."targetId" = d."id";
UPDATE "ContentReport" r SET "targetUserId" = c."userId", "snapshot" = c."body" FROM "Comment" c WHERE r."targetType" = 'comment' AND r."targetId" = c."id";
UPDATE "ContentReport" r SET "targetUserId" = p."userId", "snapshot" = p."title" FROM "MountainStoryPin" p WHERE r."targetType" = 'pin' AND r."targetId" = p."id";

-- CreateIndex
CREATE INDEX "ContentReport_status_createdAt_idx" ON "ContentReport"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ContentReport_targetUserId_idx" ON "ContentReport"("targetUserId");

-- AddForeignKey
ALTER TABLE "ContentReport" ADD CONSTRAINT "ContentReport_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
