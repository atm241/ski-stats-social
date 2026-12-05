import { NextResponse } from "next/server";
import { caller, notFound } from "@/lib/api";
import { deleteStoryPin } from "@/lib/storyPins";

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await params;
  const ok = await deleteStoryPin(me.id, id);
  return ok ? NextResponse.json({ ok: true }) : notFound();
}
