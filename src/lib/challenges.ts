import "server-only";
import { randomBytes } from "node:crypto";
import type { User } from "@/generated/prisma/client";
import { CHALLENGE_METRICS, type ChallengeMetric } from "./challengesShared";
import { languageError } from "./contentFilter";
import { prisma } from "./db";
import { listMountains, loadMountain } from "./mountain/registry";
import { currentSeasonKey } from "./season";
import { hiddenUserIds } from "./safety";
import { parseSkierKit, type SkierKit } from "./skierKit";
import { friendIds } from "./social";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const FT = 3.28084;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function makeCode(): string {
  const b = randomBytes(6);
  let out = "";
  for (let i = 0; i < 6; i++) out += ALPHABET[b[i] % ALPHABET.length];
  return out;
}

export interface ChallengeSummary {
  id: string;
  code: string;
  title: string;
  description: string | null;
  metric: ChallengeMetric;
  target: number;
  seasonKey: string;
  mountainSlug: string | null;
  mountainName: string | null;
  startDate: string | null;
  endDate: string | null;
  visibility: "public" | "friends";
  creatorName: string;
  memberCount: number;
  joined: boolean;
}

export interface ChallengeMemberStanding {
  userId: string;
  username: string;
  displayName: string;
  avatar: string;
  color: string;
  kit: SkierKit;
  progress: number;
  pct: number;
  completed: boolean;
  days: number;
  joinedAt: string;
}

export interface ChallengeDetail extends ChallengeSummary {
  creatorUsername: string;
  standings: ChallengeMemberStanding[];
  completedCount: number;
}

export async function createChallenge(
  userId: string,
  input: {
    title: unknown;
    description?: unknown;
    metric?: unknown;
    target?: unknown;
    seasonKey?: unknown;
    mountainSlug?: unknown;
    startDate?: unknown;
    endDate?: unknown;
    visibility?: unknown;
  },
) {
  const title = typeof input.title === "string" ? input.title.trim().slice(0, 80) : "";
  if (!title) return { error: "Challenge title is required." as const };

  const metricKey = typeof input.metric === "string" && input.metric in CHALLENGE_METRICS ? (input.metric as ChallengeMetric) : "vertical";
  const cfg = CHALLENGE_METRICS[metricKey];
  const rawTarget = Number(input.target);
  const target = Number.isFinite(rawTarget) ? Math.max(cfg.min, Math.min(cfg.max, Math.round(rawTarget))) : cfg.defaultTarget;

  const seasonKey =
    typeof input.seasonKey === "string" && /^\d{4}-\d{2}$/.test(input.seasonKey.trim()) ? input.seasonKey.trim() : currentSeasonKey();
  const visibility = input.visibility === "friends" ? "friends" : "public";
  const description = typeof input.description === "string" && input.description.trim() ? input.description.trim().slice(0, 260) : null;
  const startDate = typeof input.startDate === "string" && DATE_RE.test(input.startDate) ? input.startDate : null;
  const endDate = typeof input.endDate === "string" && DATE_RE.test(input.endDate) ? input.endDate : null;

  const rude = languageError(title, description);
  if (rude) return { error: rude };

  let mountainSlug: string | null = null;
  if (typeof input.mountainSlug === "string" && input.mountainSlug.trim()) {
    const slug = input.mountainSlug.trim();
    const all = await listMountains();
    if (all.some((m) => m.slug === slug)) mountainSlug = slug;
  }

  const challenge = await prisma.challenge.create({
    data: {
      code: makeCode(),
      creatorId: userId,
      title,
      description,
      metric: metricKey,
      target,
      seasonKey,
      mountainSlug,
      startDate,
      endDate,
      visibility,
      members: { create: { userId } },
    },
  });
  return { challenge };
}

export async function listChallenges(me: User | null): Promise<ChallengeSummary[]> {
  const [friends, hidden, mountains] = await Promise.all([me ? friendIds(me.id) : Promise.resolve<string[]>([]), hiddenUserIds(me?.id), listMountains()]);
  const nameBySlug = new Map(mountains.map((m) => [m.slug, m.name]));

  const rows = await prisma.challenge.findMany({
    where: {
      creatorId: { notIn: [...hidden] },
      OR: [
        { visibility: "public" },
        ...(me ? [{ creatorId: me.id }, { members: { some: { userId: me.id } } }, { visibility: "friends", creatorId: { in: friends } }] : []),
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 30,
    include: {
      creator: { select: { displayName: true } },
      members: { select: { userId: true } },
    },
  });

  return rows.map((c) => ({
    id: c.id,
    code: c.code,
    title: c.title,
    description: c.description,
    metric: (c.metric in CHALLENGE_METRICS ? c.metric : "vertical") as ChallengeMetric,
    target: c.target,
    seasonKey: c.seasonKey,
    mountainSlug: c.mountainSlug,
    mountainName: c.mountainSlug ? (nameBySlug.get(c.mountainSlug) ?? c.mountainSlug) : null,
    startDate: c.startDate,
    endDate: c.endDate,
    visibility: c.visibility === "friends" ? "friends" : "public",
    creatorName: c.creator.displayName,
    memberCount: c.members.length,
    joined: me ? c.members.some((m) => m.userId === me.id) : false,
  }));
}

export async function getChallenge(code: string, me: User | null): Promise<ChallengeDetail | null> {
  const row = await prisma.challenge.findUnique({
    where: { code: code.toUpperCase() },
    include: {
      creator: { select: { username: true, displayName: true } },
      members: {
        orderBy: { joinedAt: "asc" },
        include: {
          user: { select: { id: true, username: true, displayName: true, avatar: true, color: true, avatarUpdatedAt: true, kit: true } },
        },
      },
    },
  });
  const hidden = await hiddenUserIds(me?.id);
  if (!row || hidden.has(row.creatorId)) return null;
  const members = row.members.filter((m) => !hidden.has(m.userId));

  let mountainName: string | null = null;
  let resortFilter: string[] | null = null;
  if (row.mountainSlug) {
    try {
      const m = await loadMountain(row.mountainSlug);
      mountainName = m.name;
      resortFilter = m.resorts ?? [m.name];
    } catch {
      mountainName = row.mountainSlug;
    }
  }

  const memberIds = members.map((m) => m.userId);
  const days = memberIds.length
    ? await prisma.skiDay.findMany({
        where: {
          userId: { in: memberIds },
          seasonKey: row.seasonKey,
          flagged: false,
          ...(resortFilter ? { resortName: { in: resortFilter } } : {}),
          ...(row.startDate ? { localDate: { gte: row.startDate } } : {}),
          ...(row.endDate ? { localDate: { lte: row.endDate } } : {}),
        },
        select: {
          userId: true,
          verticalM: true,
          uphillM: true,
          runCount: true,
          resortId: true,
          resortName: true,
        },
      })
    : [];

  const metric = (row.metric in CHALLENGE_METRICS ? row.metric : "vertical") as ChallengeMetric;
  const byUser = new Map<string, typeof days>();
  for (const d of days) {
    const list = byUser.get(d.userId) ?? [];
    list.push(d);
    byUser.set(d.userId, list);
  }

  const standings: ChallengeMemberStanding[] = members
    .map((m) => {
      const userDays = byUser.get(m.userId) ?? [];
      let progress = 0;
      if (metric === "vertical") progress = Math.round(userDays.reduce((s, d) => s + d.verticalM, 0) * FT);
      else if (metric === "uphill") progress = Math.round(userDays.reduce((s, d) => s + d.uphillM, 0) * FT);
      else if (metric === "runs") progress = userDays.reduce((s, d) => s + d.runCount, 0);
      else if (metric === "resorts") progress = new Set(userDays.map((d) => d.resortId ?? d.resortName).filter(Boolean)).size;
      else progress = userDays.length;

      const pct = Math.min(100, Math.round((progress / Math.max(1, row.target)) * 100));
      return {
        userId: m.userId,
        username: m.user.username,
        displayName: m.user.displayName,
        avatar: m.user.avatar,
        color: m.user.color,
        kit: parseSkierKit(m.user.kit),
        progress,
        pct,
        completed: progress >= row.target,
        days: userDays.length,
        joinedAt: m.joinedAt.toISOString(),
      };
    })
    .sort((a, b) => b.progress - a.progress || a.displayName.localeCompare(b.displayName));

  return {
    id: row.id,
    code: row.code,
    title: row.title,
    description: row.description,
    metric,
    target: row.target,
    seasonKey: row.seasonKey,
    mountainSlug: row.mountainSlug,
    mountainName,
    startDate: row.startDate,
    endDate: row.endDate,
    visibility: row.visibility === "friends" ? "friends" : "public",
    creatorName: row.creator.displayName,
    creatorUsername: row.creator.username,
    memberCount: members.length,
    joined: me ? row.members.some((m) => m.userId === me.id) : false,
    standings,
    completedCount: standings.filter((s) => s.completed).length,
  };
}

export async function joinChallenge(userId: string, code: string) {
  const ch = await prisma.challenge.findUnique({ where: { code: code.toUpperCase() }, select: { id: true, creatorId: true } });
  if (!ch || (await hiddenUserIds(userId)).has(ch.creatorId)) return false;
  await prisma.challengeMember.upsert({
    where: { challengeId_userId: { challengeId: ch.id, userId } },
    create: { challengeId: ch.id, userId },
    update: {},
  });
  return true;
}

export async function leaveChallenge(userId: string, code: string) {
  const ch = await prisma.challenge.findUnique({ where: { code: code.toUpperCase() }, select: { id: true } });
  if (!ch) return false;
  await prisma.challengeMember.deleteMany({ where: { challengeId: ch.id, userId } });
  return true;
}
