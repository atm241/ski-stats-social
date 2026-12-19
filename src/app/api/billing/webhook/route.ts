import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { FOUNDER_CAP, isPaidPassKind, nextSeasonExpiry } from "@/lib/plans";
import { verifyStripeSignature } from "@/lib/stripeSignature";

interface StripeCheckoutEvent {
  type?: string;
  data?: {
    object?: {
      payment_status?: string;
      customer?: string | null;
      client_reference_id?: string | null;
      metadata?: { userId?: string; kind?: string };
    };
  };
}

export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret) {
    return NextResponse.json({ error: "Stripe webhook secret not configured." }, { status: 503 });
  }

  const rawBody = await req.text();
  const sig = req.headers.get("stripe-signature");
  if (!verifyStripeSignature(rawBody, sig, secret)) {
    return NextResponse.json({ error: "Invalid Stripe signature." }, { status: 400 });
  }

  let event: StripeCheckoutEvent;
  try {
    event = JSON.parse(rawBody) as StripeCheckoutEvent;
  } catch {
    return NextResponse.json({ error: "Malformed JSON." }, { status: 400 });
  }

  if (event.type === "checkout.session.completed") {
    const obj = event.data?.object;
    const userId = obj?.metadata?.userId || obj?.client_reference_id;
    const kind = obj?.metadata?.kind;
    const customerId = typeof obj?.customer === "string" ? obj.customer : null;

    if (obj?.payment_status === "paid" && userId && isPaidPassKind(kind)) {
      await prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: { id: true, planTier: true, founderNumber: true },
        });
        if (!user) return;

        if (kind === "founder") {
          if (user.planTier === "founder" && user.founderNumber !== null) return;
          const agg = await tx.user.aggregate({ _max: { founderNumber: true } });
          const nextNum = (agg._max.founderNumber ?? 0) + 1;
          await tx.user.update({
            where: { id: user.id },
            data: {
              planTier: "founder",
              planExpiresAt: null,
              founderNumber: user.founderNumber ?? (nextNum <= FOUNDER_CAP ? nextNum : nextNum),
              ...(customerId ? { stripeCustomerId: customerId } : {}),
            },
          });
        } else if (user.planTier !== "founder") {
          await tx.user.update({
            where: { id: user.id },
            data: {
              planTier: "winter",
              planExpiresAt: nextSeasonExpiry(),
              ...(customerId ? { stripeCustomerId: customerId } : {}),
            },
          });
        }
      });
    }
  }

  return NextResponse.json({ received: true });
}
