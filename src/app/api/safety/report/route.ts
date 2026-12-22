import { after, NextResponse } from "next/server";
import { userFromRequest } from "@/lib/auth";
import { notifyModerators } from "@/lib/moderation";
import { clientIp, rateLimit } from "@/lib/rateLimit";
import { createContentReport } from "@/lib/safety";

export async function POST(req: Request) {
  const { user } = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await rateLimit(`report:${user.id}:${clientIp(req.headers)}`, 20, 15 * 60_000))) {
    return NextResponse.json({ error: "Too many reports in a short time." }, { status: 429 });
  }
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const r = await createContentReport(user.id, { targetType: body.targetType, targetId: body.targetId, reason: body.reason, details: body.details });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  if (r.isNew) after(() => notifyModerators(r.id));
  return NextResponse.json({ id: r.id, received: true });
}
