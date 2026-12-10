import "server-only";
import type { User } from "@/generated/prisma/client";
import { prisma } from "./db";
import { loadMountain } from "./mountain/registry";
import { analyzePolylineTerrain } from "./mountain/solar";
import { createTerrain, densify } from "./mountain/terrain";
import { friendIds } from "./social";
import { isPulseTag, type LineCardView, type PulseTag, type PulseView } from "./pulsesShared";
import { isVisibility } from "./visibility";

const PULSE_TTL_MS = 48 * 3600_000;

async function visibilityWhere(me: User | null) {
  if (!me) return { visibility: "public" };
  const friends = [...(await friendIds(me.id))];
  return {
    OR: [
      { visibility: "public" },
      { userId: me.id },
      ...(friends.length ? [{ visibility: "friends", userId: { in: friends } }] : []),
    ],
  };
}

/** Active (non-expired 48h) snow condition pulses visible to `me` on a 3D mountain. */
export async function mountainPulses(slug: string, me: User | null): Promise<PulseView[]> {
  const vis = await visibilityWhere(me);
  const rows = await prisma.conditionPulse.findMany({
    where: { mountain: slug, expiresAt: { gt: new Date() }, ...vis },
    orderBy: [{ verifiedOnSnow: "desc" }, { createdAt: "desc" }],
    take: 40,
    include: { user: { select: { username: true, displayName: true, color: true, avatarUpdatedAt: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    mountain: r.mountain,
    zone: r.zone,
    lat: r.lat,
    lon: r.lon,
    tag: isPulseTag(r.tag) ? r.tag : "powder",
    snowDepthCm: r.snowDepthCm,
    notes: r.notes,
    visibility: r.visibility,
    verifiedOnSnow: r.verifiedOnSnow,
    createdAt: r.createdAt.toISOString(),
    expiresAt: r.expiresAt.toISOString(),
    user: r.user,
    isMine: me?.id === r.userId,
  }));
}

/** Resolves drop-in coordinates & optional LiDAR terrain stats for a named run/peak on `slug`. */
async function resolveZoneOnMountain(slug: string, zoneOrTrail: string | null) {
  const mt = await loadMountain(slug);
  const terrain = createTerrain(mt);
  const q = zoneOrTrail?.trim().toLowerCase();
  if (q) {
    const run = mt.runs.find((r) => r.name?.toLowerCase() === q);
    if (run && run.coords.length >= 2) {
      const path = densify(run.coords.map(([lon, lat]) => terrain.toXZ(lon, lat)), 12);
      const stats = analyzePolylineTerrain(path, terrain);
      const [lon, lat] = run.coords[0];
      return { lat, lon, stats, matchedTrail: run.name ?? null };
    }
    const peak = mt.peaks.find((p) => p.name.toLowerCase() === q);
    if (peak) {
      return { lat: peak.coord[1], lon: peak.coord[0], stats: null, matchedTrail: null };
    }
  }
  return { lat: terrain.centerLat, lon: terrain.centerLon, stats: null, matchedTrail: null };
}

/**
 * Drops a 48-hour decaying Snow Pulse. `verifiedOnSnow` is set to true ONLY when the user has a
 * GPS-backed SkiDay at this mountain within the past 48 hours.
 */
export async function createConditionPulse(
  userId: string,
  slug: string,
  input: { zone: unknown; tag: unknown; snowDepthCm?: unknown; notes?: unknown; visibility?: unknown; lat?: unknown; lon?: unknown },
) {
  if (!isPulseTag(input.tag)) return { error: "Invalid snow condition tag." as const };
  const zone = typeof input.zone === "string" ? input.zone.trim().slice(0, 80) : "";
  if (!zone) return { error: "Zone or trail name is required." as const };
  const visibility = isVisibility(input.visibility) ? input.visibility : "public";
  const depthRaw = input.snowDepthCm !== undefined && input.snowDepthCm !== null && input.snowDepthCm !== "" ? Number(input.snowDepthCm) : null;
  const snowDepthCm = depthRaw !== null && Number.isFinite(depthRaw) && depthRaw >= 0 && depthRaw <= 400 ? Math.round(depthRaw) : null;
  const notes = typeof input.notes === "string" && input.notes.trim() ? input.notes.trim().slice(0, 220) : null;

  const loc = await resolveZoneOnMountain(slug, zone);
  const lat = typeof input.lat === "number" && Number.isFinite(input.lat) ? input.lat : loc.lat;
  const lon = typeof input.lon === "number" && Number.isFinite(input.lon) ? input.lon : loc.lon;

  // Strict GPS verification: user logged a SkiDay on this mountain in the past 48h
  const since = new Date(Date.now() - PULSE_TTL_MS);
  const recentDay = await prisma.skiDay.findFirst({
    where: {
      userId,
      endedAt: { gte: since },
      runs: { some: { mountain: slug } },
    },
    select: { id: true },
  });

  const pulse = await prisma.conditionPulse.create({
    data: {
      userId,
      mountain: slug,
      zone,
      lat,
      lon,
      tag: input.tag as PulseTag,
      snowDepthCm,
      notes,
      visibility,
      verifiedOnSnow: !!recentDay,
      expiresAt: new Date(Date.now() + PULSE_TTL_MS),
    },
    include: { user: { select: { username: true, displayName: true, color: true, avatarUpdatedAt: true } } },
  });
  return { pulse };
}

/** 3D Freeride Line Cards visible to `me` on a mountain (respecting private/friends secret stashes). */
export async function mountainLineCards(slug: string, me: User | null): Promise<LineCardView[]> {
  const vis = await visibilityWhere(me);
  const rows = await prisma.lineCard.findMany({
    where: { mountain: slug, ...vis },
    orderBy: [{ maxPitchDeg: "desc" }, { createdAt: "desc" }],
    take: 40,
    include: { user: { select: { username: true, displayName: true, color: true, avatarUpdatedAt: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    mountain: r.mountain,
    name: r.name,
    trailRef: r.trailRef,
    lat: r.lat,
    lon: r.lon,
    maxPitchDeg: r.maxPitchDeg,
    avgPitchDeg: r.avgPitchDeg,
    verticalM: r.verticalM,
    aspect: r.aspect,
    visibility: r.visibility,
    notes: r.notes,
    createdAt: r.createdAt.toISOString(),
    user: r.user,
    isMine: me?.id === r.userId,
  }));
}

export async function createLineCard(
  userId: string,
  slug: string,
  input: {
    name: unknown;
    trailRef?: unknown;
    notes?: unknown;
    visibility?: unknown;
    aspect?: unknown;
    maxPitchDeg?: unknown;
    avgPitchDeg?: unknown;
    verticalM?: unknown;
    lat?: unknown;
    lon?: unknown;
  },
) {
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 80) : "";
  if (!name) return { error: "Line name is required." as const };
  const trailRef = typeof input.trailRef === "string" && input.trailRef.trim() ? input.trailRef.trim().slice(0, 80) : null;
  const visibility = isVisibility(input.visibility) ? input.visibility : "public";
  const notes = typeof input.notes === "string" && input.notes.trim() ? input.notes.trim().slice(0, 300) : null;

  const loc = await resolveZoneOnMountain(slug, trailRef ?? name);
  const lat = typeof input.lat === "number" && Number.isFinite(input.lat) ? input.lat : loc.lat;
  const lon = typeof input.lon === "number" && Number.isFinite(input.lon) ? input.lon : loc.lon;

  const num = (v: unknown, fallback: number, min: number, max: number) => {
    const n = typeof v === "number" ? v : Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
  };
  const validAspect = (v: unknown) => (typeof v === "string" && /^(N|NE|E|SE|S|SW|W|NW)$/.test(v) ? v : null);

  const card = await prisma.lineCard.create({
    data: {
      userId,
      mountain: slug,
      name,
      trailRef: loc.matchedTrail ?? trailRef,
      lat,
      lon,
      maxPitchDeg: loc.stats ? loc.stats.maxPitchDeg : num(input.maxPitchDeg, 35, 10, 75),
      avgPitchDeg: loc.stats ? loc.stats.avgPitchDeg : num(input.avgPitchDeg, 28, 8, 65),
      verticalM: loc.stats ? loc.stats.verticalDropM : num(input.verticalM, 300, 20, 2500),
      aspect: loc.stats ? loc.stats.aspect : (validAspect(input.aspect) ?? "N"),
      visibility,
      notes,
    },
    include: { user: { select: { username: true, displayName: true, color: true, avatarUpdatedAt: true } } },
  });
  return { card };
}
