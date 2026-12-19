import "server-only";
import type { PaidPassKind } from "./plans";
export { verifyStripeSignature } from "./stripeSignature";

export function priceIdFor(kind: PaidPassKind): string | null {
  const raw = kind === "founder" ? process.env.STRIPE_FOUNDER_PRICE_ID : process.env.STRIPE_WINTER_PRICE_ID;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : null;
}

export function stripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY?.trim() && (priceIdFor("founder") || priceIdFor("winter")));
}

export interface CheckoutSessionParams {
  priceId: string;
  userId: string;
  email?: string | null;
  customerId?: string | null;
  kind: PaidPassKind;
  successUrl: string;
  cancelUrl: string;
}

/** Zero-dependency Stripe Checkout Session creator using standard REST form encoding. */
export async function createCheckoutSession(opts: CheckoutSessionParams): Promise<{ id: string; url: string }> {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) throw new Error("Stripe secret key is not configured.");

  const body = new URLSearchParams({
    mode: "payment",
    "line_items[0][price]": opts.priceId,
    "line_items[0][quantity]": "1",
    client_reference_id: opts.userId,
    "metadata[userId]": opts.userId,
    "metadata[kind]": opts.kind,
    success_url: opts.successUrl,
    cancel_url: opts.cancelUrl,
    allow_promotion_codes: "true",
  });
  if (opts.customerId) {
    body.set("customer", opts.customerId);
  } else if (opts.email) {
    body.set("customer_email", opts.email);
  }

  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await res.json().catch(() => ({}))) as { id?: string; url?: string; error?: { message?: string } };
  if (!res.ok || !data.id || !data.url) {
    throw new Error(data.error?.message ?? `Stripe checkout failed (${res.status}).`);
  }
  return { id: data.id, url: data.url };
}
