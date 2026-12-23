import { NextResponse } from "next/server";
import { caller } from "@/lib/api";
import { languageError } from "@/lib/contentFilter";
import { listMountains } from "@/lib/mountain/registry";
import { activeMountainSessions, createCrewSession } from "@/lib/radar";
import { rateLimit } from "@/lib/rateLimit";

export async function GET(req: Request) {
  const me = await caller(req);
  const mountain = new URL(req.url).searchParams.get("mountain");
  if (!mountain) return NextResponse.json({ sessions: [] });
  return NextResponse.json({ sessions: await activeMountainSessions(mountain, me) });
}

export async function POST(req: Request) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await rateLimit(`radar-create:${me.id}`, 10, 10 * 60_000))) return NextResponse.json({ error: "Too many radar sessions created. Try again shortly." }, { status: 429 });
  const body = (await req.json().catch(() => ({}))) as { mountain?: unknown; title?: unknown };
  const mountain = typeof body.mountain === "string" ? body.mountain : "";
  if (!mountain || !(await listMountains()).some((m) => m.slug === mountain)) {
    return NextResponse.json({ error: "Unknown 3D mountain." }, { status: 400 });
  }
  const rude = languageError(body.title);
  if (rude) return NextResponse.json({ error: rude }, { status: 400 });
  const session = await createCrewSession(me.id, mountain, typeof body.title === "string" ? body.title : undefined);
  return NextResponse.json({ session }, { status: 201 });
}
