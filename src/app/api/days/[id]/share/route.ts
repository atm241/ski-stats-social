import { NextResponse } from "next/server";
import { caller, notFound } from "@/lib/api";
import { appUrl } from "@/lib/magicLink";
import { activeShareCodeForDay, getOrCreateDayShareLink, revokeDayShareLinks } from "@/lib/shareLinks";

/** Check active share link for one of your days. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const code = await activeShareCodeForDay(me.id, id);
  return NextResponse.json({ code, url: code ? `${appUrl()}/s/${code}` : null });
}

/** Mint (or return existing active) share link for one of your days. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const link = await getOrCreateDayShareLink(me.id, id);
  if (!link) return notFound();
  return NextResponse.json({ code: link.code, url: `${appUrl()}/s/${link.code}` });
}

/** Revoke active share links for one of your days. */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await revokeDayShareLinks(me.id, id))) return notFound();
  return NextResponse.json({ revoked: true });
}
