import { NextResponse } from "next/server";
import { caller } from "@/lib/api";
import { rateLimit } from "@/lib/rateLimit";
import { removeRopeReport, reportRope, ropeReports } from "@/lib/ropeReports";

type Params = { params: Promise<{ slug: string }> };

/** Report that a run just opened. Body: { "run": "High Rustler" }. Answers with the mountain's reports, as DELETE does. */
export async function POST(req: Request, { params }: Params) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await rateLimit(`rope:${me.id}`, 10, 60 * 60_000))) return NextResponse.json({ error: "That's a lot of rope drops. Try again in an hour." }, { status: 429 });
  const { run } = (await req.json().catch(() => ({}))) as { run?: unknown };
  const { slug } = await params;
  const res = await reportRope(me.id, slug, run);
  return "error" in res ? NextResponse.json(res, { status: 400 }) : NextResponse.json({ reports: await ropeReports(slug, me) }, { status: 201 });
}

/** Take back your own report. Body: { "id": "…" } */
export async function DELETE(req: Request, { params }: Params) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = (await req.json().catch(() => ({}))) as { id?: unknown };
  const { slug } = await params;
  if (typeof id !== "string" || !(await removeRopeReport(me.id, slug, id))) return NextResponse.json({ error: "That report is already gone." }, { status: 404 });
  return NextResponse.json({ reports: await ropeReports(slug, me) });
}
