import { NextResponse } from "next/server";
import { caller } from "@/lib/api";
import { rateLimit } from "@/lib/rateLimit";
import { createStoryPin, mountainStoryPins } from "@/lib/storyPins";

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const pins = await mountainStoryPins(slug, await caller(req));
  return NextResponse.json({ pins });
}

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await rateLimit(`story-pin:${me.id}`, 25, 10 * 60_000))) {
    return NextResponse.json({ error: "Too many 3D pins dropped. Try again shortly." }, { status: 429 });
  }
  const { slug } = await params;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const res = await createStoryPin(me.id, slug, {
    title: body.title,
    body: body.body,
    category: body.category,
    lat: body.lat,
    lon: body.lon,
    eleM: body.eleM,
    visibility: body.visibility,
  });
  if ("error" in res) return NextResponse.json({ error: res.error }, { status: 400 });
  return NextResponse.json({ pin: res.pin }, { status: 201 });
}
