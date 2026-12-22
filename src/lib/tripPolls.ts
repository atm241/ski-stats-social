import "server-only";
import { randomBytes } from "node:crypto";
import type { User } from "@/generated/prisma/client";
import { languageError } from "./contentFilter";
import { prisma } from "./db";
import { listMountains } from "./mountain/registry";
import { hiddenUserIds } from "./safety";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PASSES = new Set(["any", "ikon", "epic", "indy"]);

function makePollCode(): string {
  const b = randomBytes(6);
  let out = "";
  for (let i = 0; i < 6; i++) out += ALPHABET[b[i] % ALPHABET.length];
  return out;
}

export interface TripPollOptionView {
  id: string;
  mountainSlug: string;
  mountainName: string;
  score: number;
  upvotes: number;
  vetoes: number;
  myVote: number; // -1, 0, or 1
  voters: { username: string; displayName: string; color: string; avatarUpdatedAt?: Date | string | null; score: number }[];
}

export interface TripPollView {
  id: string;
  code: string;
  title: string;
  targetDates: string | null;
  passFilter: string;
  notes: string | null;
  createdAt: string;
  host: { username: string; displayName: string; color: string; avatarUpdatedAt?: Date | string | null };
  options: TripPollOptionView[];
  leaderSlug: string | null;
}

export async function createTripPoll(
  userId: string,
  input: { title: unknown; targetDates?: unknown; passFilter?: unknown; notes?: unknown; mountains: unknown },
) {
  const title = typeof input.title === "string" ? input.title.trim().slice(0, 80) : "";
  if (!title) return { error: "Trip title is required." as const };
  const rawSlugs = Array.isArray(input.mountains) ? input.mountains.filter((x): x is string => typeof x === "string") : [];
  const all = await listMountains();
  const bySlug = new Map(all.map((m) => [m.slug, m.name]));
  const unique = [...new Set(rawSlugs)].filter((s) => bySlug.has(s)).slice(0, 6);
  if (unique.length < 2) return { error: "Pick at least 2 candidate 3D mountains." as const };

  const passFilter = typeof input.passFilter === "string" && PASSES.has(input.passFilter) ? input.passFilter : "any";
  const targetDates = typeof input.targetDates === "string" && input.targetDates.trim() ? input.targetDates.trim().slice(0, 60) : null;
  const notes = typeof input.notes === "string" && input.notes.trim() ? input.notes.trim().slice(0, 300) : null;

  const rude = languageError(title, targetDates, notes);
  if (rude) return { error: rude };

  const poll = await prisma.tripPoll.create({
    data: {
      code: makePollCode(),
      hostId: userId,
      title,
      targetDates,
      passFilter,
      notes,
      options: {
        create: unique.map((slug) => ({ mountainSlug: slug, mountainName: bySlug.get(slug)! })),
      },
    },
    include: { options: true },
  });
  return { poll };
}

export async function getTripPoll(code: string, me: User | null): Promise<TripPollView | null> {
  const poll = await prisma.tripPoll.findUnique({
    where: { code: code.toUpperCase() },
    include: {
      host: { select: { username: true, displayName: true, color: true, avatarUpdatedAt: true } },
      options: {
        include: {
          votes: { include: { user: { select: { id: true, username: true, displayName: true, color: true, avatarUpdatedAt: true } } } },
        },
      },
    },
  });
  const hidden = await hiddenUserIds(me?.id);
  if (!poll || hidden.has(poll.hostId)) return null;

  const options: TripPollOptionView[] = poll.options
    .map((o) => {
      let score = 0;
      let upvotes = 0;
      let vetoes = 0;
      let myVote = 0;
      for (const v of o.votes) {
        score += v.score;
        if (v.score > 0) upvotes++;
        if (v.score < 0) vetoes++;
        if (me && v.userId === me.id) myVote = v.score;
      }
      return {
        id: o.id,
        mountainSlug: o.mountainSlug,
        mountainName: o.mountainName,
        score,
        upvotes,
        vetoes,
        myVote,
        voters: o.votes.filter((v) => !hidden.has(v.userId)).map((v) => ({ username: v.user.username, displayName: v.user.displayName, color: v.user.color, avatarUpdatedAt: v.user.avatarUpdatedAt, score: v.score })),
      };
    })
    .sort((a, b) => b.score - a.score || b.upvotes - a.upvotes || a.mountainName.localeCompare(b.mountainName));

  return {
    id: poll.id,
    code: poll.code,
    title: poll.title,
    targetDates: poll.targetDates,
    passFilter: poll.passFilter,
    notes: poll.notes,
    createdAt: poll.createdAt.toISOString(),
    host: poll.host,
    options,
    leaderSlug: options[0]?.mountainSlug ?? null,
  };
}

export async function userTripPolls(userId: string) {
  const polls = await prisma.tripPoll.findMany({
    where: { hostId: { notIn: [...(await hiddenUserIds(userId))] }, OR: [{ hostId: userId }, { options: { some: { votes: { some: { userId } } } } }] },
    orderBy: { createdAt: "desc" },
    take: 20,
    include: {
      host: { select: { displayName: true } },
      options: { include: { _count: { select: { votes: true } } } },
    },
  });
  return polls.map((p) => ({
    id: p.id,
    code: p.code,
    title: p.title,
    targetDates: p.targetDates,
    hostName: p.host.displayName,
    optionCount: p.options.length,
    voteCount: p.options.reduce((s, o) => s + o._count.votes, 0),
  }));
}

export async function voteTripPollOption(userId: string, code: string, optionId: string, score: number) {
  const opt = await prisma.tripPollOption.findFirst({
    where: { id: optionId, poll: { code: code.toUpperCase(), hostId: { notIn: [...(await hiddenUserIds(userId))] } } },
    select: { id: true },
  });
  if (!opt) return false;
  if (score === 0) {
    await prisma.tripPollVote.deleteMany({ where: { optionId, userId } });
  } else {
    const clean = score > 0 ? 1 : -1;
    await prisma.tripPollVote.upsert({
      where: { optionId_userId: { optionId, userId } },
      create: { optionId, userId, score: clean },
      update: { score: clean },
    });
  }
  return true;
}
