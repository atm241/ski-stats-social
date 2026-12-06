import { NextResponse } from "next/server";
import { userFromRequest } from "@/lib/auth";
import { clientIp, rateLimit } from "@/lib/rateLimit";
import { createContentReport } from "@/lib/safety";

export async function POST(req: Request) {
  const { user } = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await rateLimit(`report:${user.id}:${clientIp(req.headers)}`, 20, 15 * 60_000))) {
    return NextResponse.json({ error: "Too many reports in a short time." }, { status: 429 });
  }
  const body = (await req.json().catch(() => ({}))) as {
    targetType?: string;
    targetId?: string;
    reason?: string;
    details?: string;
  };
  const r = await createContentReport(user.id, {
    targetType: String(body.targetType ?? ""),
    targetId: String(body.targetId ?? ""),
    reason: String(body.reason ?? "other"),
    details: body.details ?? null,
  });
  return r.ok ? NextResponse.json({ id: r.id, received: true }) : NextResponse.json({ error: r.error }, { status: 400 });
}
