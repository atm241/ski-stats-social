import { NextResponse } from "next/server";
import { caller } from "@/lib/api";
import { setDayKudos } from "@/lib/kudos";

/** 🔥 kudos on a ski day. Body (optional): { "like": true | false }; omit to toggle. Returns { liked, count }. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in to give kudos." }, { status: 401 });
  const { id } = await params;
  const { like } = (await req.json().catch(() => ({}))) as { like?: unknown };
  const r = await setDayKudos(me.id, id, typeof like === "boolean" ? like : undefined);
  return r.ok ? NextResponse.json({ liked: r.liked, count: r.count }) : NextResponse.json({ error: r.error }, { status: r.status });
}
