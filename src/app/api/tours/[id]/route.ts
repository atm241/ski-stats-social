import { NextResponse } from "next/server";
import { caller, notFound } from "@/lib/api";
import { deleteTourPlan } from "@/lib/tours";

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await params;
  if (!(await deleteTourPlan(me.id, id))) return notFound();
  return NextResponse.json({ ok: true });
}
