import { NextResponse } from "next/server";
import { caller } from "@/lib/api";
import { prisma } from "@/lib/db";
import { rateLimit } from "@/lib/rateLimit";
import { parseSkierKit } from "@/lib/skierKit";

export async function GET(req: Request) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  return NextResponse.json({ kit: parseSkierKit(me.kit) });
}

export async function PUT(req: Request) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await rateLimit(`kit:${me.id}`, 30, 10 * 60_000))) return NextResponse.json({ error: "Too many fit updates. Try again shortly." }, { status: 429 });
  const body = (await req.json().catch(() => null)) as unknown;
  const kit = parseSkierKit(body);
  await prisma.user.update({ where: { id: me.id }, data: { kit: JSON.stringify(kit) } });
  return NextResponse.json({ kit });
}
