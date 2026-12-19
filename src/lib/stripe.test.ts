import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyStripeSignature } from "./stripeSignature";

function sign(payload: string, secret: string, ts: number) {
  const sig = createHmac("sha256", secret).update(`${ts}.${payload}`, "utf8").digest("hex");
  return `t=${ts},v1=${sig}`;
}

describe("verifyStripeSignature", () => {
  const secret = "whsec_test_123456";
  const payload = JSON.stringify({ id: "evt_1", type: "checkout.session.completed" });
  const nowSec = 1_700_000_000;

  it("accepts a valid fresh signature", () => {
    expect(verifyStripeSignature(payload, sign(payload, secret, nowSec - 10), secret, nowSec)).toBe(true);
  });

  it("rejects tampered payloads, wrong secrets, and stale timestamps", () => {
    const header = sign(payload, secret, nowSec);
    expect(verifyStripeSignature(payload + " ", header, secret, nowSec)).toBe(false);
    expect(verifyStripeSignature(payload, header, "whsec_wrong", nowSec)).toBe(false);
    expect(verifyStripeSignature(payload, sign(payload, secret, nowSec - 400), secret, nowSec)).toBe(false);
    expect(verifyStripeSignature(payload, null, secret, nowSec)).toBe(false);
  });
});
