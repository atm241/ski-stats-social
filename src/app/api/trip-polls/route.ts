import { NextResponse } from "next/server";
import { caller } from "@/lib/api";
import { rateLimit } from "@/lib/rateLimit";
import { createTripPoll, userTripPolls } from "@/lib/tripPolls";

export async function GET(req: Request) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ polls: [] });
  return NextResponse.json({ polls: await userTripPolls(me.id) });
}

export async function POST(req: Request) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await rateLimit(`poll-create:${me.id}`, 10, 10 * 60_000))) return NextResponse.json({ error: "Too many polls created. Try again shortly." }, { status: 429 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const res = await createTripPoll(me.id, {
    title: body.title,
    targetDates: body.targetDates,
    passFilter: body.passFilter,
    notes: body.notes,
    mountains: body.mountains,
  });
  if ("error" in res) return NextResponse.json({ error: res.error }, { status: 400 });
  return NextResponse.json({ poll: res.poll }, { status: 201 });
}
