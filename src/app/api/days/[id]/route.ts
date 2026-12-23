import { NextResponse } from "next/server";
import { announceDay } from "@/lib/activity";
import { apiDay, apiPhoto, apiUser, caller, notFound } from "@/lib/api";
import type { ApiDayDetail } from "@/lib/apiTypes";
import { languageError } from "@/lib/contentFilter";
import { prisma } from "@/lib/db";
import { setDayVisibility } from "@/lib/privacy";
import { setDayGear } from "@/lib/quiver";
import { loadDay } from "@/lib/views";
import { isVisibility } from "@/lib/visibility";

const PROFILE_POINTS = 400;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = await loadDay(id, await caller(req));
  if (!view) return notFound();
  const { day, track, segments, labels, companions, comments, runs } = view;
  const step = Math.max(1, Math.ceil(track.pts.length / PROFILE_POINTS));
  const body: ApiDayDetail = {
    ...(await apiDay(day)),
    visibility: day.visibility,
    isMine: view.isMine,
    photos: view.photos.map(apiPhoto),
    maxPhotos: view.maxPhotos,
    kudos: view.kudos,
    shareCode: view.shareCode,
    gear: day.gear ? { id: day.gear.id, name: day.gear.name, kind: day.gear.kind } : null,
    timezone: day.timezone,
    startedAt: day.startedAt.getTime(),
    endedAt: day.endedAt.getTime(),
    skiTimeS: day.skiTimeS,
    liftTimeS: day.liftTimeS,
    liftWaitS: day.liftWaitS,
    longestRunM: day.longestRunM,
    peakEleM: day.peakEleM,
    timeline: segments
      .map((s, i) => {
        const r = runs.get(i);
        return {
          kind: s.kind,
          startT: s.startT,
          endT: s.endT,
          verticalM: s.verticalM,
          maxSpeedMps: s.maxSpeedMps,
          name: labels[i]?.names.join(" → ") ?? null,
          difficulty: labels[i]?.difficulty ?? null,
          run: r ? { id: r.id, likes: r.likes, liked: r.liked, canLike: r.canLike, trail: r.trail } : undefined,
        };
      })
      .filter((s) => s.kind === "run" || s.kind === "lift" || s.kind === "skin"),
    profile: track.pts.filter((_, i) => i % step === 0).map((p) => [p[0], p[3]]),
    skiedWith: companions.map((c) => ({ user: apiUser(c.user), dayId: c.day.id, runs: c.runs, lifts: c.lifts })),
    comments: comments.map((c) => ({ id: c.id, user: apiUser(c.user), body: c.body, createdAt: c.createdAt.getTime(), canDelete: c.canDelete })),
    canComment: view.canComment,
  };
  return NextResponse.json(body);
}

/** The owner updates day visibility, assigned quiver gear, and/or 1-line caption. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { visibility?: unknown; gearId?: unknown; caption?: unknown };
  const hasVisibility = body.visibility !== undefined;
  const hasGear = body.gearId !== undefined;
  const hasCaption = body.caption !== undefined;
  if (!hasVisibility && !hasGear && !hasCaption) {
    return NextResponse.json({ error: "Provide visibility, gearId, or caption." }, { status: 400 });
  }
  const result: Record<string, unknown> = {};
  if (hasVisibility) {
    if (!isVisibility(body.visibility)) return NextResponse.json({ error: "visibility must be public, friends or private." }, { status: 400 });
    if (!(await setDayVisibility(me.id, id, body.visibility))) return notFound();
    await announceDay(id);
    result.visibility = body.visibility;
  }
  if (hasGear) {
    if (body.gearId !== null && typeof body.gearId !== "string") {
      return NextResponse.json({ error: "gearId must be a string or null." }, { status: 400 });
    }
    const res = await setDayGear(me.id, id, body.gearId);
    if (!res.ok) return notFound();
    result.gearId = body.gearId;
  }
  if (hasCaption) {
    if (body.caption !== null && typeof body.caption !== "string") {
      return NextResponse.json({ error: "caption must be a string or null." }, { status: 400 });
    }
    const cleaned = typeof body.caption === "string" ? body.caption.trim().slice(0, 240) || null : null;
    const rude = languageError(cleaned);
    if (rude) return NextResponse.json({ error: rude }, { status: 400 });
    const { count } = await prisma.skiDay.updateMany({ where: { id, userId: me.id }, data: { caption: cleaned } });
    if (count === 0) return notFound();
    result.caption = cleaned;
  }
  return NextResponse.json(result);
}
