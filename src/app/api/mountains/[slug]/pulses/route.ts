import { NextResponse } from "next/server";
import { caller } from "@/lib/api";
import { createConditionPulse, mountainPulses } from "@/lib/pulses";
import { rateLimit } from "@/lib/rateLimit";

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const pulses = await mountainPulses(slug, await caller(req));
  return NextResponse.json({ pulses });
}

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await rateLimit(`pulse:${me.id}`, 20, 10 * 60_000))) return NextResponse.json({ error: "Too many pulses posted. Try again shortly." }, { status: 429 });
  const { slug } = await params;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const res = await createConditionPulse(me.id, slug, {
    zone: body.zone,
    tag: body.tag,
    snowDepthCm: body.snowDepthCm,
    notes: body.notes,
    visibility: body.visibility,
    lat: body.lat,
    lon: body.lon,
  });
  if ("error" in res) return NextResponse.json({ error: res.error }, { status: 400 });
  return NextResponse.json({ pulse: res.pulse }, { status: 201 });
}
