import { NextResponse } from "next/server";
import { apiUser, caller, notFound } from "@/lib/api";
import type { ApiTrailBoard } from "@/lib/apiTypes";
import { trailBoards } from "@/lib/runs";

/** A trail's leaderboards: public Local Legends (most laps), most-liked runs, and private crew runs. */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string; trail: string }> }) {
  const { slug, trail: raw } = await params;
  const trail = decodeURIComponent(raw);
  if (!/^[a-z0-9-]+$/.test(slug)) return notFound();
  const me = await caller(req);
  const b = await trailBoards(slug, trail, me).catch(() => null);
  if (!b || (!b.totalRuns && !b.friends.length)) return notFound();
  const body: ApiTrailBoard = {
    mountain: slug,
    trail,
    difficulty: b.difficulty,
    totalRuns: b.totalRuns,
    legends: b.legends.map((r) => ({ dayId: r.dayId, user: apiUser(r.user), localDate: r.localDate, laps: r.laps })),
    liked: b.liked.map((r) => ({ dayId: r.dayId, user: apiUser(r.user), localDate: r.day.localDate, likes: r.likeCount })),
    friends: b.friends.map((r) => ({ runId: r.runId, dayId: r.dayId, user: apiUser(r.user), localDate: r.localDate, maxSpeedMps: r.maxSpeedMps, durationS: r.durationS })),
  };
  return NextResponse.json(body);
}
