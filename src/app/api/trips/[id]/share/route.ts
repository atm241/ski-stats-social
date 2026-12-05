import { NextResponse } from "next/server";
import { caller, notFound } from "@/lib/api";
import { appUrl } from "@/lib/magicLink";
import { activeShareCodeForTrip, getOrCreateTripShareLink, revokeTripShareLinks } from "@/lib/shareLinks";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const code = await activeShareCodeForTrip(me.id, id);
  return NextResponse.json({ code, url: code ? `${appUrl()}/s/${code}` : null });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const link = await getOrCreateTripShareLink(me.id, id);
  if (!link) return notFound();
  return NextResponse.json({ code: link.code, url: `${appUrl()}/s/${link.code}` });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await revokeTripShareLinks(me.id, id))) return notFound();
  return NextResponse.json({ revoked: true });
}
