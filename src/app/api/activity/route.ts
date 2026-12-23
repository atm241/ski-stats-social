import { NextResponse } from "next/server";
import { activity, markSeen } from "@/lib/activity";
import { caller } from "@/lib/api";
import type { ApiActivity } from "@/lib/apiTypes";

export async function GET(req: Request) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body: ApiActivity = { items: await activity(me) };
  return NextResponse.json(body);
}

/** Marks activity as read. Body: { "seenAt": <`at` of the newest entry shown> } */
export async function POST(req: Request) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { seenAt } = (await req.json().catch(() => ({}))) as { seenAt?: unknown };
  if (typeof seenAt !== "number" || !(seenAt > 0)) return NextResponse.json({ error: "seenAt must be a time." }, { status: 400 });
  await markSeen(me.id, seenAt);
  return NextResponse.json({ ok: true });
}
