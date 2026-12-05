import { NextResponse } from "next/server";
import { caller, notFound } from "@/lib/api";
import { rateLimit } from "@/lib/rateLimit";
import { getTripPoll, voteTripPollOption } from "@/lib/tripPolls";

export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await rateLimit(`poll-vote:${me.id}`, 60, 10 * 60_000))) return NextResponse.json({ error: "Too many votes at once. Try again shortly." }, { status: 429 });
  const { code } = await params;
  const body = (await req.json().catch(() => ({}))) as { optionId?: unknown; score?: unknown };
  if (typeof body.optionId !== "string" || typeof body.score !== "number") {
    return NextResponse.json({ error: "optionId and numeric score (-1, 0, 1) required." }, { status: 400 });
  }
  const ok = await voteTripPollOption(me.id, code, body.optionId, body.score);
  if (!ok) return notFound();
  const poll = await getTripPoll(code, me);
  return NextResponse.json({ poll });
}
