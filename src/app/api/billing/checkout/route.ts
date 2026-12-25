import { NextResponse } from "next/server";
import { caller, notFound } from "@/lib/api";
import { prisma } from "@/lib/db";
import { FEATURES } from "@/lib/features";
import { FOUNDER_CAP, isPaidPassKind } from "@/lib/plans";
import { createCheckoutSession, priceIdFor, stripeConfigured } from "@/lib/stripe";

export async function POST(req: Request) {
  if (!FEATURES.passes) return notFound();
  const me = await caller(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as { kind?: unknown };
  if (!isPaidPassKind(body.kind)) {
    return NextResponse.json({ error: "Pass kind must be founder or winter." }, { status: 400 });
  }
  const kind = body.kind;

  if (kind === "founder") {
    const claimed = await prisma.user.count({ where: { planTier: "founder" } });
    if (claimed >= FOUNDER_CAP) {
      return NextResponse.json({ error: "All Founder Passes have been claimed." }, { status: 409 });
    }
  }

  const priceId = priceIdFor(kind);
  if (!stripeConfigured() || !priceId) {
    return NextResponse.json({
      configured: false,
      message: "Direct checkout opens soon — reserve your spot below.",
    });
  }

  const appUrl = (process.env.APP_URL || "http://localhost:3100").replace(/\/$/, "");
  try {
    const session = await createCheckoutSession({
      priceId,
      userId: me.id,
      email: me.email,
      customerId: me.stripeCustomerId,
      kind,
      successUrl: `${appUrl}/pricing?checkout=success&kind=${kind}`,
      cancelUrl: `${appUrl}/pricing?checkout=cancelled`,
    });
    return NextResponse.json({ configured: true, url: session.url });
  } catch (err) {
    console.error("Stripe checkout error:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Couldn't start checkout. Try again shortly." }, { status: 502 });
  }
}
