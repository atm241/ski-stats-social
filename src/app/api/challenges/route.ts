import { NextResponse } from "next/server";
import { caller } from "@/lib/api";
import { createChallenge, listChallenges } from "@/lib/challenges";
import { rateLimit } from "@/lib/rateLimit";

export async function GET(req: Request) {
  const me = await caller(req);
  return NextResponse.json({ challenges: await listChallenges(me) });
}

export async function POST(req: Request) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await rateLimit(`challenge-create:${me.id}`, 10, 10 * 60_000))) {
    return NextResponse.json({ error: "Too many challenges created. Try again shortly." }, { status: 429 });
  }
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const res = await createChallenge(me.id, {
    title: body.title,
    description: body.description,
    metric: body.metric,
    target: body.target,
    seasonKey: body.seasonKey,
    mountainSlug: body.mountainSlug,
    startDate: body.startDate,
    endDate: body.endDate,
    visibility: body.visibility,
  });
  if ("error" in res) return NextResponse.json({ error: res.error }, { status: 400 });
  return NextResponse.json({ challenge: res.challenge }, { status: 201 });
}
