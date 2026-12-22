import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

function createClient() {
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
  // GPS tracks are the big columns: never load them unless a query asks (`omit: { track: false }`).
  return new PrismaClient({ adapter, omit: { skiDay: { track: true, segments: true } } });
}

const globalForPrisma = globalThis as unknown as { prisma?: ReturnType<typeof createClient> };

function getClient() {
  const cached = globalForPrisma.prisma as (ReturnType<typeof createClient> & Record<string, unknown>) | undefined;
  // In `next dev`, a schema migration + `prisma generate` can leave an older PrismaClient
  // on `globalThis` missing newer model delegates (e.g. `tripPoll`). Recreate automatically.
  if (
    cached &&
    cached.tripPoll &&
    cached.tourPlan &&
    cached.crewSession &&
    cached.conditionPulse &&
    cached.challenge &&
    cached.mountainStoryPin &&
    cached.userBlock &&
    cached.contentReport &&
    cached.dayPhoto &&
    cached.dayRecording
  ) {
    return cached;
  }
  if (cached && typeof cached.$disconnect === "function") void cached.$disconnect().catch(() => {});
  const next = createClient();
  if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = next;
  return next;
}

export const prisma = getClient();
