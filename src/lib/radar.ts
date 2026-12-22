import "server-only";
import { randomBytes } from "node:crypto";
import type { User } from "@/generated/prisma/client";
import { languageError } from "./contentFilter";
import { prisma } from "./db";
import { loadMountain } from "./mountain/registry";
import { hiddenUserIds } from "./safety";
import { friendIds } from "./social";
import { projectOnMountain } from "./radarProjection";

const SESSION_TTL_MS = 8 * 3600_000;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function makeCrewCode(): string {
  const bytes = randomBytes(6);
  let out = "";
  for (let i = 0; i < 6; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

export interface RadarMemberView {
  user: { username: string; displayName: string; color: string; avatarUpdatedAt?: Date | string | null };
  lat: number;
  lon: number;
  eleM: number;
  speedMps: number;
  statusText: string;
  trailName: string | null;
  progressPct: number | null;
  etaMin: number | null;
  shout: string | null;
  shoutAt: string | null;
  updatedAt: string;
  isMe: boolean;
}

export interface CrewSessionView {
  id: string;
  code: string;
  mountain: string;
  title: string;
  expiresAt: string;
  host: { username: string; displayName: string; color: string; avatarUpdatedAt?: Date | string | null };
  members: RadarMemberView[];
}

export async function createCrewSession(userId: string, mountain: string, title?: string) {
  const mt = await loadMountain(mountain);
  const cleanTitle = title?.trim().slice(0, 60) || `${mt.name} Crew`;
  const session = await prisma.crewSession.create({
    data: {
      code: makeCrewCode(),
      hostId: userId,
      mountain,
      title: cleanTitle,
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    },
    include: { host: { select: { username: true, displayName: true, color: true, avatarUpdatedAt: true } } },
  });
  return session;
}

export async function getCrewSession(code: string, me: User | null): Promise<CrewSessionView | null> {
  const s = await prisma.crewSession.findUnique({
    where: { code: code.toUpperCase() },
    include: {
      host: { select: { username: true, displayName: true, color: true, avatarUpdatedAt: true } },
      pings: {
        orderBy: { updatedAt: "desc" },
        include: { user: { select: { username: true, displayName: true, color: true, avatarUpdatedAt: true } } },
      },
    },
  });
  const hidden = await hiddenUserIds(me?.id);
  if (!s || s.expiresAt <= new Date() || hidden.has(s.hostId)) return null;
  return {
    id: s.id,
    code: s.code,
    mountain: s.mountain,
    title: s.title,
    expiresAt: s.expiresAt.toISOString(),
    host: s.host,
    members: s.pings.filter((p) => !hidden.has(p.userId)).map((p) => ({
      user: p.user,
      lat: p.lat,
      lon: p.lon,
      eleM: p.eleM,
      speedMps: p.speedMps,
      statusText: p.statusText,
      trailName: p.trailName,
      progressPct: p.progressPct,
      etaMin: p.etaMin,
      shout: p.shout,
      shoutAt: p.shoutAt?.toISOString() ?? null,
      updatedAt: p.updatedAt.toISOString(),
      isMe: me?.id === p.userId,
    })),
  };
}

/** Active radar sessions on `mountain` hosted by `me`, joined by `me`, or hosted by mutual friends. */
export async function activeMountainSessions(mountain: string, me: User | null) {
  if (!me) return [];
  const friends = [...(await friendIds(me.id))];
  const rows = await prisma.crewSession.findMany({
    where: {
      mountain,
      expiresAt: { gt: new Date() },
      hostId: { notIn: [...(await hiddenUserIds(me.id))] },
      OR: [{ hostId: me.id }, { pings: { some: { userId: me.id } } }, ...(friends.length ? [{ hostId: { in: friends } }] : [])],
    },
    orderBy: { createdAt: "desc" },
    take: 10,
    include: {
      host: { select: { username: true, displayName: true, color: true, avatarUpdatedAt: true } },
      _count: { select: { pings: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    title: r.title,
    expiresAt: r.expiresAt.toISOString(),
    host: r.host,
    memberCount: r._count.pings,
  }));
}

export async function upsertCrewPing(
  userId: string,
  code: string,
  input: { lat?: unknown; lon?: unknown; eleM?: unknown; speedMps?: unknown; shout?: unknown },
) {
  const session = await prisma.crewSession.findUnique({ where: { code: code.toUpperCase() } });
  if (!session || session.expiresAt <= new Date() || (await hiddenUserIds(userId)).has(session.hostId)) return { error: "Session not found or expired." as const, status: 404 as const };

  const existing = await prisma.crewPing.findUnique({ where: { sessionId_userId: { sessionId: session.id, userId } } });
  const mt = await loadMountain(session.mountain);
  const [west, south, east, north] = mt.bbox;
  const lat = typeof input.lat === "number" && Number.isFinite(input.lat) ? input.lat : (existing?.lat ?? (south + north) / 2);
  const lon = typeof input.lon === "number" && Number.isFinite(input.lon) ? input.lon : (existing?.lon ?? (west + east) / 2);
  const eleM = typeof input.eleM === "number" && Number.isFinite(input.eleM) ? input.eleM : (existing?.eleM ?? 0);
  const speedMps = typeof input.speedMps === "number" && Number.isFinite(input.speedMps) ? Math.max(0, input.speedMps) : (existing?.speedMps ?? 0);

  const proj = projectOnMountain(mt, lat, lon, speedMps);
  const shout = typeof input.shout === "string" ? input.shout.trim().slice(0, 60) || null : undefined;

  const rude = languageError(shout);
  if (rude) return { error: rude, status: 400 as const };

  const ping = await prisma.crewPing.upsert({
    where: { sessionId_userId: { sessionId: session.id, userId } },
    create: {
      sessionId: session.id,
      userId,
      lat,
      lon,
      eleM,
      speedMps,
      statusText: proj.statusText,
      trailName: proj.trailName,
      progressPct: proj.progressPct,
      etaMin: proj.etaMin,
      shout: shout ?? null,
      shoutAt: shout ? new Date() : null,
    },
    update: {
      lat,
      lon,
      eleM,
      speedMps,
      statusText: proj.statusText,
      trailName: proj.trailName,
      progressPct: proj.progressPct,
      etaMin: proj.etaMin,
      ...(shout !== undefined ? { shout, shoutAt: shout ? new Date() : null } : {}),
    },
  });
  return { ping };
}

export async function leaveCrewSession(userId: string, code: string) {
  const session = await prisma.crewSession.findUnique({ where: { code: code.toUpperCase() }, select: { id: true } });
  if (!session) return false;
  await prisma.crewPing.deleteMany({ where: { sessionId: session.id, userId } });
  return true;
}
