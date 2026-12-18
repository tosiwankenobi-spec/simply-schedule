import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import {
  AI_DAILY_CAPS,
  NEVER_PAYWALLED,
  PLUS_PRICES,
  aiUseAllowed,
  canUseFeature,
  planForSubscriptionStatus,
} from "../src/lib/billing";
import {
  plusCheckoutParams,
  verifyStripeSignature,
} from "../src/lib/billing.server";

describe("Plus pricing", () => {
  it("is CA$9.99/month and CA$79/year in CAD cents", () => {
    expect(PLUS_PRICES.month.amountCents).toBe(999);
    expect(PLUS_PRICES.year.amountCents).toBe(7900);
    expect(PLUS_PRICES.month.currency).toBe("cad");
    expect(PLUS_PRICES.year.currency).toBe("cad");
  });

  it("builds inline price_data checkout params with user metadata", () => {
    const params = plusCheckoutParams({
      userId: "user-123",
      email: "person@example.com",
      interval: "year",
    });
    expect(params["mode"]).toBe("subscription");
    expect(params["line_items[0][price_data][currency]"]).toBe("cad");
    expect(params["line_items[0][price_data][unit_amount]"]).toBe("7900");
    expect(params["line_items[0][price_data][recurring][interval]"]).toBe("year");
    expect(params["client_reference_id"]).toBe("user-123");
    expect(params["metadata[user_id]"]).toBe("user-123");
    expect(params["subscription_data[metadata][user_id]"]).toBe("user-123");
    expect(params["success_url"]).toContain("/pricing?checkout=success");
    expect(params["cancel_url"]).toContain("/pricing?checkout=cancelled");
    // Stripe Tax on, tax-exclusive prices, billing address collected;
    // still no pre-created Stripe price IDs.
    expect(params["automatic_tax[enabled]"]).toBe("true");
    expect(params["billing_address_collection"]).toBe("required");
    expect(params["line_items[0][price_data][tax_behavior]"]).toBe("exclusive");
    expect(params["customer_update[address]"]).toBeUndefined();
    expect(params["line_items[0][price]"]).toBeUndefined();
  });

  it("reuses an existing Stripe customer instead of email", () => {
    const params = plusCheckoutParams({
      userId: "user-123",
      email: "person@example.com",
      customerId: "cus_123",
      interval: "month",
    });
    expect(params["customer"]).toBe("cus_123");
    expect(params["customer_email"]).toBeUndefined();
    // Existing customer: Checkout may save the billing address for tax.
    expect(params["customer_update[address]"]).toBe("auto");
  });
});

describe("free vs Plus gating", () => {
  it("never paywalls export, delete, disconnect, privacy, or support", () => {
    for (const feature of NEVER_PAYWALLED) {
      expect(canUseFeature("free", feature)).toBe(true);
      expect(canUseFeature("plus", feature)).toBe(true);
    }
  });

  it("gates Plus features on the free plan only", () => {
    expect(canUseFeature("free", "smart_inbox")).toBe(false);
    expect(canUseFeature("free", "unlimited_connections")).toBe(false);
    expect(canUseFeature("plus", "smart_inbox")).toBe(true);
    expect(canUseFeature("plus", "booking_links")).toBe(true);
  });

  it("caps AI use per plan, higher for Plus", () => {
    expect(AI_DAILY_CAPS.plus).toBeGreaterThan(AI_DAILY_CAPS.free);
    expect(aiUseAllowed("free", AI_DAILY_CAPS.free - 1)).toBe(true);
    expect(aiUseAllowed("free", AI_DAILY_CAPS.free)).toBe(false);
    expect(aiUseAllowed("plus", AI_DAILY_CAPS.free)).toBe(true);
    expect(aiUseAllowed("plus", AI_DAILY_CAPS.plus)).toBe(false);
  });
});

describe("subscription status mapping", () => {
  it("grants Plus for active, trialing, and past_due grace", () => {
    expect(planForSubscriptionStatus("active")).toBe("plus");
    expect(planForSubscriptionStatus("trialing")).toBe("plus");
    expect(planForSubscriptionStatus("past_due")).toBe("plus");
  });

  it("returns to free for canceled, unpaid, incomplete, or missing", () => {
    expect(planForSubscriptionStatus("canceled")).toBe("free");
    expect(planForSubscriptionStatus("unpaid")).toBe("free");
    expect(planForSubscriptionStatus("incomplete_expired")).toBe("free");
    expect(planForSubscriptionStatus("none")).toBe("free");
    expect(planForSubscriptionStatus(null)).toBe("free");
    expect(planForSubscriptionStatus(undefined)).toBe("free");
  });
});

describe("Stripe webhook signature verification", () => {
  const secret = "whsec_test_secret";
  const payload = JSON.stringify({ type: "checkout.session.completed" });
  const now = 1_800_000_000;

  function header(timestamp: number, body: string, key = secret): string {
    const signature = createHmac("sha256", key)
      .update(`${timestamp}.${body}`)
      .digest("hex");
    return `t=${timestamp},v1=${signature}`;
  }

  it("accepts a valid signature", () => {
    expect(verifyStripeSignature(payload, header(now, payload), secret, 300, now)).toBe(true);
  });

  it("rejects a tampered payload", () => {
    expect(
      verifyStripeSignature(payload + " ", header(now, payload), secret, 300, now),
    ).toBe(false);
  });

  it("rejects the wrong secret", () => {
    expect(
      verifyStripeSignature(payload, header(now, payload, "whsec_other"), secret, 300, now),
    ).toBe(false);
  });

  it("rejects stale timestamps (replay protection)", () => {
    expect(
      verifyStripeSignature(payload, header(now - 3600, payload), secret, 300, now),
    ).toBe(false);
  });

  it("rejects missing or malformed headers", () => {
    expect(verifyStripeSignature(payload, null, secret, 300, now)).toBe(false);
    expect(verifyStripeSignature(payload, "garbage", secret, 300, now)).toBe(false);
    expect(verifyStripeSignature(payload, `t=${now}`, secret, 300, now)).toBe(false);
  });
});
