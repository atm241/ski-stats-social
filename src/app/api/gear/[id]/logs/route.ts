import { NextResponse } from "next/server";
import { caller } from "@/lib/api";
import { addMaintenanceLog } from "@/lib/quiver";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const res = await addMaintenanceLog(me.id, id, { kind: body.kind, date: body.date, notes: body.notes });
  if ("error" in res) return NextResponse.json({ error: res.error }, { status: res.status ?? 400 });
  return NextResponse.json({ log: res.log }, { status: 201 });
}
