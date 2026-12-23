import { NextResponse } from "next/server";
import { bearerToken } from "@/lib/appSession";
import { userFromRequest } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { hashToken } from "@/lib/tokens";

/** The iPhone app saying where to send its notifications. Body: { "token": "<Apple's device token>" } */
export async function POST(req: Request) {
  const secret = bearerToken(req.headers.get("authorization"));
  const { user } = await userFromRequest(req);
  const apiToken = user && secret ? await prisma.apiToken.findUnique({ where: { tokenHash: hashToken(secret) }, select: { id: true } }) : null;
  if (!user || !apiToken) return NextResponse.json({ error: "Sign in with the app first." }, { status: 401 });
  const { token } = (await req.json().catch(() => ({}))) as { token?: unknown };
  if (typeof token !== "string" || !/^[0-9a-f]{64,200}$/i.test(token)) return NextResponse.json({ error: "That isn't a device token." }, { status: 400 });
  // the phone belongs to whoever signed in on it last
  const owner = { userId: user.id, apiTokenId: apiToken.id };
  await prisma.pushDevice.upsert({ where: { token }, create: { token, ...owner }, update: owner });
  return NextResponse.json({ ok: true });
}
