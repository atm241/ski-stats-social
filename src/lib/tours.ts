import "server-only";
import type { User } from "@/generated/prisma/client";
import { prisma } from "./db";
import { friendIds } from "./social";
import type { TourPlanView, TourWaypoint } from "./tourPlanner";
import { isVisibility } from "./visibility";

export async function mountainTours(mountain: string, me: User | null): Promise<TourPlanView[]> {
  const friends = me ? [...(await friendIds(me.id))] : [];
  const vis = me
    ? {
        OR: [
          { visibility: "public" },
          { userId: me.id },
          ...(friends.length ? [{ visibility: "friends", userId: { in: friends } }] : []),
        ],
      }
    : { visibility: "public" };

  const rows = await prisma.tourPlan.findMany({
    where: { mountain, ...vis },
    orderBy: { updatedAt: "desc" },
    take: 40,
    include: { user: { select: { username: true, displayName: true, color: true, avatarUpdatedAt: true } } },
  });

  return rows.map((r) => ({
    id: r.id,
    mountain: r.mountain,
    name: r.name,
    notes: r.notes,
    visibility: r.visibility,
    waypoints: JSON.parse(r.waypoints) as TourWaypoint[],
    distanceM: r.distanceM,
    gainM: r.gainM,
    dropM: r.dropM,
    maxPitchDeg: r.maxPitchDeg,
    avgPitchDeg: r.avgPitchDeg,
    aspect: r.aspect,
    avyExposurePct: r.avyExposurePct,
    createdAt: r.createdAt.toISOString(),
    user: r.user,
    isMine: me?.id === r.userId,
  }));
}

export async function createTourPlan(userId: string, body: Record<string, unknown>) {
  const mountain = typeof body.mountain === "string" ? body.mountain.trim().slice(0, 80) : "";
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
  if (!mountain || !name) return { error: "Mountain and tour name are required." as const };

  const rawWps = Array.isArray(body.waypoints) ? body.waypoints : [];
  const waypoints: TourWaypoint[] = [];
  for (const w of rawWps.slice(0, 120)) {
    if (!Array.isArray(w) || w.length < 2) continue;
    const lon = Number(w[0]);
    const lat = Number(w[1]);
    const ele = Number(w[2] ?? 0);
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    waypoints.push([+lon.toFixed(6), +lat.toFixed(6), Number.isFinite(ele) ? Math.round(ele) : 0]);
  }
  if (waypoints.length < 2) return { error: "Drop at least 2 waypoints on the 3D terrain." as const };

  const num = (v: unknown, fallback = 0) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };
  const visibility = isVisibility(body.visibility) ? body.visibility : "private";
  const notes = typeof body.notes === "string" && body.notes.trim() ? body.notes.trim().slice(0, 400) : null;
  const aspect = typeof body.aspect === "string" && /^(N|NE|E|SE|S|SW|W|NW)$/.test(body.aspect) ? body.aspect : "N";

  const tour = await prisma.tourPlan.create({
    data: {
      userId,
      mountain,
      name,
      notes,
      visibility,
      waypoints: JSON.stringify(waypoints),
      distanceM: Math.max(0, num(body.distanceM)),
      gainM: Math.max(0, num(body.gainM)),
      dropM: Math.max(0, num(body.dropM)),
      maxPitchDeg: Math.max(0, Math.min(85, Math.round(num(body.maxPitchDeg)))),
      avgPitchDeg: Math.max(0, Math.min(85, Math.round(num(body.avgPitchDeg)))),
      aspect,
      avyExposurePct: Math.max(0, Math.min(1, num(body.avyExposurePct))),
    },
  });
  return { tour };
}

export async function deleteTourPlan(userId: string, id: string) {
  const res = await prisma.tourPlan.deleteMany({ where: { id, userId } });
  return res.count > 0;
}
