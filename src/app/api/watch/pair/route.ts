import { NextResponse } from "next/server";
import { clientIp, rateLimit } from "@/lib/rateLimit";
import { startPairing } from "@/lib/watchPairing";

/** The watch app asks for a code to show. No sign-in: the code is useless until someone signed in enters it. */
export async function POST(req: Request) {
  if (!(await rateLimit(`watch-pair:${clientIp(req.headers)}`, 20, 15 * 60_000))) return NextResponse.json({ error: "Too many codes. Try again in a few minutes." }, { status: 429 });
  return NextResponse.json(await startPairing());
}
