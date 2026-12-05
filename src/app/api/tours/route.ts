import { NextResponse } from "next/server";
import { caller } from "@/lib/api";
import { rateLimit } from "@/lib/rateLimit";
import { createTourPlan, mountainTours } from "@/lib/tours";

export async function GET(req: Request) {
  const mountain = new URL(req.url).searchParams.get("mountain");
  if (!mountain) return NextResponse.json({ tours: [] });
  return NextResponse.json({ tours: await mountainTours(mountain, await caller(req)) });
}

export async function POST(req: Request) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await rateLimit(`tour:${me.id}`, 25, 10 * 60_000))) return NextResponse.json({ error: "Too many tours saved. Try again shortly." }, { status: 429 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const res = await createTourPlan(me.id, body);
  if ("error" in res) return NextResponse.json({ error: res.error }, { status: 400 });
  return NextResponse.json({ tour: res.tour }, { status: 201 });
}
