import { NextResponse } from "next/server";
import { normalizeEmail } from "@/lib/magicLink";
import { clientIp, rateLimit } from "@/lib/rateLimit";
import { reviewSignIn } from "@/lib/reviewSignIn";

/** Signs Apple's reviewer in to the phone app with a code (src/lib/reviewSignIn.ts). Body: { email, code }. */
export async function POST(req: Request) {
  if (!(await rateLimit(`review-ip:${clientIp(req.headers)}`, 5, 15 * 60_000)) || !(await rateLimit("review", 30, 60 * 60_000)))
    return NextResponse.json({ error: "Too many tries. Wait a few minutes." }, { status: 429 });
  const body = (await req.json().catch(() => ({}))) as { email?: unknown; code?: unknown };
  const token = await reviewSignIn(normalizeEmail(String(body.email ?? "")) ?? "", String(body.code ?? ""));
  return token ? NextResponse.json({ token }) : NextResponse.json({ error: "That code isn't right." }, { status: 401 });
}
