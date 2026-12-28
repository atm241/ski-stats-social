import { NextResponse } from "next/server";
import { normalizeEmail, requestLoginLink } from "@/lib/magicLink";
import { isReviewEmail } from "@/lib/reviewSignIn";
import { clientIp, rateLimit } from "@/lib/rateLimit";

/** The phone app asks for a sign-in email. The link in it ends by opening the app with a token. */
export async function POST(req: Request) {
  if (!(await rateLimit(`login-ip:${clientIp(req.headers)}`, 10, 15 * 60_000))) return NextResponse.json({ error: "Too many sign-in emails from here. Try again in a few minutes." }, { status: 429 });
  const body = (await req.json().catch(() => ({}))) as { email?: string };
  // before the address check: a reviewer may have typed the code in here too
  if (isReviewEmail(String(body.email ?? ""))) return NextResponse.json({ sentTo: "App review", needsCode: true });
  const email = normalizeEmail(String(body.email ?? ""));
  if (!email) return NextResponse.json({ error: "That doesn't look like an email address." }, { status: 400 });
  const r = await requestLoginLink(email, { app: true });
  return r.ok ? NextResponse.json({ sentTo: email, devLink: r.devLink }) : NextResponse.json({ error: r.error }, { status: r.undelivered ? 502 : 429 });
}
