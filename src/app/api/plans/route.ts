import { NextResponse } from "next/server";
import { caller } from "@/lib/api";
import { rateLimit } from "@/lib/rateLimit";
import { clearSkiPlan, setSkiPlan, skiPlans } from "@/lib/skiPlans";

const signInFirst = () => NextResponse.json({ error: "Sign in first." }, { status: 401 });
const tooMany = () => NextResponse.json({ error: "Too many changes at once. Try again shortly." }, { status: 429 });
const allowed = (userId: string) => rateLimit(`ski-plan:${userId}`, 60, 10 * 60_000);

/** When and where you and your friends are skiing in the next two weeks. */
export async function GET(req: Request) {
  const me = await caller(req);
  if (!me) return signInFirst();
  return NextResponse.json(await skiPlans(me));
}

/** Body: { "date": "2027-01-02", "mountain": "park-city" }. One mountain a day: a second one replaces the first. */
export async function POST(req: Request) {
  const me = await caller(req);
  if (!me) return signInFirst();
  if (!(await allowed(me.id))) return tooMany();
  const body = ((await req.json().catch(() => null)) ?? {}) as { date?: unknown; mountain?: unknown };
  const error = await setSkiPlan(me.id, body);
  if (error) return NextResponse.json({ error }, { status: 400 });
  return NextResponse.json(await skiPlans(me));
}

/** Body: { "date": "2027-01-02" } */
export async function DELETE(req: Request) {
  const me = await caller(req);
  if (!me) return signInFirst();
  if (!(await allowed(me.id))) return tooMany();
  const body = ((await req.json().catch(() => null)) ?? {}) as { date?: unknown };
  await clearSkiPlan(me.id, body.date);
  return NextResponse.json(await skiPlans(me));
}
