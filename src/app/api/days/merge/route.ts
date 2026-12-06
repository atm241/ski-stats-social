import { NextResponse } from "next/server";
import { userFromRequest } from "@/lib/auth";
import { mergeSameDaySessions } from "@/lib/mergeDays";
import { clientIp, rateLimit } from "@/lib/rateLimit";

/** Merges two same-date ski sessions belonging to the signed-in user into one day. */
export async function POST(req: Request) {
  const { user } = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await rateLimit(`merge:${user.id}:${clientIp(req.headers)}`, 20, 10 * 60_000))) {
    return NextResponse.json({ error: "Too many merge requests." }, { status: 429 });
  }
  const body = (await req.json().catch(() => ({}))) as { primaryId?: string; secondaryId?: string };
  if (!body.primaryId || !body.secondaryId) {
    return NextResponse.json({ error: "primaryId and secondaryId are required." }, { status: 400 });
  }
  const r = await mergeSameDaySessions(user.id, body.primaryId, body.secondaryId);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json({
    id: r.day.id,
    localDate: r.day.localDate,
    verticalM: r.day.verticalM,
    runCount: r.day.runCount,
  });
}
