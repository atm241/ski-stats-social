import { NextResponse } from "next/server";
import { setNotify } from "@/lib/activity";
import { ACTIVITY_KINDS, isActivityKind } from "@/lib/activityShared";
import { caller } from "@/lib/api";
import type { ApiNotificationSettings } from "@/lib/apiTypes";
import { pushConfigured } from "@/lib/push";

const settings = (off: string[]): ApiNotificationSettings => ({ off, kinds: [...ACTIVITY_KINDS], push: pushConfigured() });

export async function GET(req: Request) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  return NextResponse.json(settings(me.notifyOff));
}

/** Turn one kind on or off. Body: { "kind": "kudos", "on": false } */
export async function PATCH(req: Request) {
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { kind, on } = (await req.json().catch(() => ({}))) as { kind?: unknown; on?: unknown };
  if (!isActivityKind(kind) || typeof on !== "boolean") return NextResponse.json({ error: "Provide a kind, and on as true or false." }, { status: 400 });
  return NextResponse.json(settings(await setNotify(me, kind, on)));
}
