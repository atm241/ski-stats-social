import { NextResponse } from "next/server";
import { apiUser } from "@/lib/api";
import type { ApiBlocked } from "@/lib/apiTypes";
import { userFromRequest } from "@/lib/auth";
import { clientIp, rateLimit } from "@/lib/rateLimit";
import { blockUserByUsername, listBlockedUsers, unblockUserByUsername } from "@/lib/safety";

export async function GET(req: Request) {
  const { user } = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body: ApiBlocked = { blocked: (await listBlockedUsers(user.id)).map(apiUser) };
  return NextResponse.json(body);
}

export async function POST(req: Request) {
  const { user } = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await rateLimit(`block:${user.id}:${clientIp(req.headers)}`, 30, 10 * 60_000))) {
    return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  }
  const body = (await req.json().catch(() => ({}))) as { username?: string };
  if (!body.username) return NextResponse.json({ error: "Missing username." }, { status: 400 });
  const r = await blockUserByUsername(user.id, body.username);
  return r.ok ? NextResponse.json({ blocked: r.username }) : NextResponse.json({ error: r.error }, { status: 400 });
}

export async function DELETE(req: Request) {
  const { user } = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { username?: string };
  if (!body.username) return NextResponse.json({ error: "Missing username." }, { status: 400 });
  await unblockUserByUsername(user.id, body.username);
  return NextResponse.json({ unblocked: body.username });
}
