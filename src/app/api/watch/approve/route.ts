import { NextResponse } from "next/server";
import { caller } from "@/lib/api";
import { rateLimit } from "@/lib/rateLimit";
import { approvePairing } from "@/lib/watchPairing";

/** Connects the watch showing a code to the caller's account. Body: { "code": "K7M2QP" } */
export async function POST(req: Request) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await rateLimit(`watch-approve:${me.id}`, 10, 10 * 60_000))) return NextResponse.json({ error: "Too many tries. Wait a few minutes." }, { status: 429 });
  const { code } = ((await req.json().catch(() => null)) ?? {}) as { code?: unknown };
  if (!(await approvePairing(me.id, String(code ?? "")))) return NextResponse.json({ error: "No watch is showing that code. Check it, or get a new code on the watch." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
