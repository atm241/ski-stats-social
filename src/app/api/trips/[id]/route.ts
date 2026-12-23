import { NextResponse } from "next/server";
import { apiDay, apiUser, caller, notFound } from "@/lib/api";
import type { ApiTripDetail } from "@/lib/apiTypes";
import { languageError } from "@/lib/contentFilter";
import { loadTrip, updateTrip } from "@/lib/trips";
import { isVisibility } from "@/lib/visibility";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = await loadTrip(id, await caller(req));
  if (!view) return notFound();
  const { trip, user, isMine, shareCode, days, totals, runs, lifts, maxSpeedMps, crew, mountain, conquest } = view;
  const body: ApiTripDetail = {
    id: trip.id,
    title: trip.title,
    startDate: trip.startDate,
    endDate: trip.endDate,
    primaryResort: trip.primaryResort,
    mountain,
    dayCount: totals.days,
    verticalM: totals.verticalM,
    runCount: runs,
    user: apiUser(user),
    isMine,
    notes: trip.notes,
    shareCode,
    lifts,
    maxSpeedMps,
    distanceM: totals.distanceM,
    skiTimeS: totals.skiTimeS,
    days: await Promise.all(days.map((d) => apiDay({ ...d, user }))),
    crew: crew.map((c) => ({ user: apiUser(c.user), sharedDays: c.sharedDays, runs: c.runs, lifts: c.lifts })),
    conquest: conquest
      ? {
          slug: conquest.slug,
          name: conquest.name,
          skied: conquest.completion.skied,
          total: conquest.completion.total,
          newlyUnlocked: conquest.newlyUnlocked,
          liftsRidden: conquest.liftsRidden.length,
          totalLifts: conquest.totalLifts,
        }
      : null,
  };
  return NextResponse.json(body);
}

/** Owner updates trip title, notes, or visibility. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { title?: unknown; notes?: unknown; visibility?: unknown };
  const patch: { title?: string; notes?: string | null; visibility?: "public" | "friends" | "private" } = {};
  if (typeof body.title === "string") patch.title = body.title;
  if (typeof body.notes === "string" || body.notes === null) patch.notes = body.notes;
  if (body.visibility !== undefined) {
    if (!isVisibility(body.visibility)) return NextResponse.json({ error: "Invalid visibility." }, { status: 400 });
    patch.visibility = body.visibility;
  }
  const rude = languageError(patch.title, patch.notes);
  if (rude) return NextResponse.json({ error: rude }, { status: 400 });
  const updated = await updateTrip(me.id, id, patch);
  if (!updated) return notFound();
  return NextResponse.json({ id: updated.id, title: updated.title, notes: updated.notes, visibility: updated.visibility });
}
