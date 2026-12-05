import { NextResponse } from "next/server";
import { caller, notFound } from "@/lib/api";
import { getCrewSession, leaveCrewSession, upsertCrewPing } from "@/lib/radar";
import { rateLimit } from "@/lib/rateLimit";

export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const session = await getCrewSession(code, await caller(req));
  if (!session) return notFound();
  return NextResponse.json({ session });
}

export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await rateLimit(`radar-ping:${me.id}`, 120, 10 * 60_000))) return NextResponse.json({ error: "Slow down on radar pings." }, { status: 429 });
  const { code } = await params;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const res = await upsertCrewPing(me.id, code, {
    lat: body.lat,
    lon: body.lon,
    eleM: body.eleM,
    speedMps: body.speedMps,
    shout: body.shout,
  });
  if ("error" in res) return NextResponse.json({ error: res.error }, { status: res.status });
  const session = await getCrewSession(code, me);
  return NextResponse.json({ session });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { code } = await params;
  await leaveCrewSession(me.id, code);
  return NextResponse.json({ ok: true });
}
