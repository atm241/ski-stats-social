import { NextResponse } from "next/server";
import { caller } from "@/lib/api";
import { createLineCard, mountainLineCards } from "@/lib/pulses";
import { rateLimit } from "@/lib/rateLimit";

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const lines = await mountainLineCards(slug, await caller(req));
  return NextResponse.json({ lines });
}

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await rateLimit(`line:${me.id}`, 20, 10 * 60_000))) return NextResponse.json({ error: "Too many line cards created. Try again shortly." }, { status: 429 });
  const { slug } = await params;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const res = await createLineCard(me.id, slug, {
    name: body.name,
    trailRef: body.trailRef,
    notes: body.notes,
    visibility: body.visibility,
    aspect: body.aspect,
    maxPitchDeg: body.maxPitchDeg,
    avgPitchDeg: body.avgPitchDeg,
    verticalM: body.verticalM,
    lat: body.lat,
    lon: body.lon,
  });
  if ("error" in res) return NextResponse.json({ error: res.error }, { status: 400 });
  return NextResponse.json({ card: res.card }, { status: 201 });
}
