import "server-only";
import { prisma } from "./db";
import { type LiftWaitSummary, summarizeLiftWaits } from "./liftWaits";

/**
 * Historical crowdsourced lift-wait forecast for a 3D mountain, derived from indexed
 * LiftRide.waitS values across clean days (aggregate anonymous queue times, never user-identifying).
 */
export async function liftWaitForecast(mountain: string): Promise<LiftWaitSummary[]> {
  const rows = await prisma.liftRide.findMany({
    where: { mountain, flagged: false, waitS: { not: null } },
    select: { lift: true, startedAt: true, waitS: true, dayType: true, day: { select: { timezone: true } } },
    take: 50_000,
  });
  return summarizeLiftWaits(
    rows.map((r) => ({
      lift: r.lift,
      startedAt: r.startedAt,
      waitS: r.waitS!,
      dayType: r.dayType,
      timezone: r.day.timezone,
    })),
  );
}
