import { NextResponse } from "next/server";
import { caller, notFound } from "@/lib/api";
import { getChallenge, joinChallenge, leaveChallenge } from "@/lib/challenges";
import { rateLimit } from "@/lib/rateLimit";

export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await rateLimit(`challenge-join:${me.id}`, 30, 10 * 60_000))) {
    return NextResponse.json({ error: "Too many requests. Try again shortly." }, { status: 429 });
  }
  const { code } = await params;
  const ok = await joinChallenge(me.id, code);
  if (!ok) return notFound();
  return NextResponse.json({ challenge: await getChallenge(code, me) });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { code } = await params;
  const ok = await leaveChallenge(me.id, code);
  if (!ok) return notFound();
  return NextResponse.json({ challenge: await getChallenge(code, me) });
}
