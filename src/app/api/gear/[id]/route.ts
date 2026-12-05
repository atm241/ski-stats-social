import { NextResponse } from "next/server";
import { caller, notFound } from "@/lib/api";
import { deleteGearItem, updateGearItem } from "@/lib/quiver";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const item = await updateGearItem(me.id, id, body);
  if (!item) return notFound();
  return NextResponse.json({ item });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await params;
  if (!(await deleteGearItem(me.id, id))) return notFound();
  return NextResponse.json({ ok: true });
}
