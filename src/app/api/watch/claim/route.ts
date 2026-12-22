import { NextResponse } from "next/server";
import { claimPairing } from "@/lib/watchPairing";

/** The watch checks whether its code was entered yet. Body: { "secret": "…" } from /api/watch/pair. */
export async function POST(req: Request) {
  const { secret } = ((await req.json().catch(() => null)) ?? {}) as { secret?: unknown };
  if (typeof secret !== "string" || !secret) return NextResponse.json({ error: "Missing secret." }, { status: 400 });
  return NextResponse.json(await claimPairing(secret), { headers: { "Cache-Control": "no-store" } });
}
