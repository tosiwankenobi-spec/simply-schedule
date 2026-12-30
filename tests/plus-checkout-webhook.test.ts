import { describe, expect, it } from "vitest";
import {
  applyStripeEvent,
  getBillingState,
  matchingPlusPriceId,
  plusCheckoutParams,
  type StripeEventDeps,
} from "@/lib/billing.server";
import { PLUS_PRICES } from "@/lib/billing";

type Row = NonNullable<Awaited<ReturnType<NonNullable<StripeEventDeps["readRow"]>>>>;

/** An in-memory stand-in for the subscriptions table and Stripe's own copy. */
function world(stripeSubs: Record<string, { status: string; interval?: string }> = {}) {
  const rows = new Map<string, Row>();
  const deps: StripeEventDeps = {
    readRow: async (userId) => rows.get(userId) ?? null,
    userIdForCustomer: async (customerId) =>
      [...rows.values()].find((row) => row.stripe_customer_id === customerId)?.user_id ?? null,
    fetchSubscription: async (id) => {
      const sub = stripeSubs[id];
      return sub
        ? {
            id,
            status: sub.status,
            items: { data: [{ price: { recurring: { interval: sub.interval ?? "month" } } }] },
          }
        : null;
    },
    upsert: async (input) => {
      const before = rows.get(input.userId);
      rows.set(input.userId, {
        user_id: input.userId,
        plan: "",
        status: input.status,
        stripe_customer_id: input.customerId ?? before?.stripe_customer_id ?? null,
        stripe_subscription_id: input.subscriptionId ?? before?.stripe_subscription_id ?? null,
        billing_interval: input.interval ?? before?.billing_interval ?? null,
        current_period_end: before?.current_period_end ?? null,
        cancel_at_period_end: input.cancelAtPeriodEnd ?? false,
      });
    },
  };
  const plan = async (userId: string, owner = false) =>
    (
      await getBillingState(userId, {
        readRow: async (id) => rows.get(id) ?? null,
        configured: true,
        hasGrant: async () => owner,
      })
    );
  return { rows, deps, stripeSubs, plan };
}

const checkoutCompleted = (userId: string, sub = "sub_1", customer = "cus_1") => ({
  type: "checkout.session.completed",
  data: {
    object: {
      client_reference_id: userId,
      customer,
      subscription: sub,
      payment_status: "paid",
    },
  },
});
const subEvent = (type: string, status: string, sub = "sub_1", customer = "cus_1") => ({
  type: `customer.subscription.${type}`,
  data: { object: { id: sub, customer, status } },
});

describe("Stripe webhook: who gets Plus", () => {
  it("a paid checkout turns Plus on for the user who paid, and only them", async () => {
    const w = world({ sub_1: { status: "active", interval: "year" } });
    await applyStripeEvent(checkoutCompleted("user-a"), w.deps);
    expect((await w.plan("user-a")).plan).toBe("plus");
    expect((await w.plan("user-a")).interval).toBe("year");
    expect((await w.plan("user-b")).plan).toBe("free");
  });

  it("an unpaid checkout grants nothing", async () => {
    const w = world();
    const event = checkoutCompleted("user-a");
    event.data.object.payment_status = "unpaid";
    await applyStripeEvent(event, w.deps);
    expect((await w.plan("user-a")).plan).toBe("free");
  });

  it("the same event delivered twice leaves the same state", async () => {
    const w = world({ sub_1: { status: "active" } });
    await applyStripeEvent(checkoutCompleted("user-a"), w.deps);
    const once = structuredClone(w.rows.get("user-a"));
    await applyStripeEvent(checkoutCompleted("user-a"), w.deps);
    expect(w.rows.get("user-a")).toEqual(once);
  });

  it.each(["canceled", "unpaid", "incomplete_expired"])(
    "a subscription that becomes %s removes Plus",
    async (status) => {
      const w = world({ sub_1: { status: "active" } });
      await applyStripeEvent(checkoutCompleted("user-a"), w.deps);
      w.stripeSubs["sub_1"] = { status };
      await applyStripeEvent(subEvent("updated", status), w.deps);
      expect((await w.plan("user-a")).plan).toBe("free");
    },
  );

  it("a deleted subscription removes Plus, found by the saved Stripe customer", async () => {
    const w = world({ sub_1: { status: "active" } });
    await applyStripeEvent(checkoutCompleted("user-a"), w.deps);
    w.stripeSubs["sub_1"] = { status: "canceled" };
    await applyStripeEvent(subEvent("deleted", "canceled"), w.deps);
    expect((await w.plan("user-a")).plan).toBe("free");
  });

  it("a failed payment keeps Plus while Stripe retries, then removes it when retries end", async () => {
    const w = world({ sub_1: { status: "active" } });
    await applyStripeEvent(checkoutCompleted("user-a"), w.deps);
    w.stripeSubs["sub_1"] = { status: "past_due" };
    await applyStripeEvent(
      { type: "invoice.payment_failed", data: { object: { customer: "cus_1", subscription: "sub_1" } } },
      w.deps,
    );
    expect((await w.plan("user-a")).plan).toBe("plus");
    w.stripeSubs["sub_1"] = { status: "unpaid" };
    await applyStripeEvent(
      {
        type: "invoice.payment_failed",
        data: {
          object: {
            customer: "cus_1",
            parent: { subscription_details: { subscription: "sub_1" } },
          },
        },
      },
      w.deps,
    );
    expect((await w.plan("user-a")).plan).toBe("free");
  });

  it("a late 'checkout completed' cannot bring back a subscription Stripe has ended", async () => {
    const w = world({ sub_1: { status: "canceled" } });
    await applyStripeEvent(checkoutCompleted("user-a"), w.deps);
    expect((await w.plan("user-a")).plan).toBe("free");
  });

  it("an old ended subscription does not switch off a newer paid one", async () => {
    const w = world({ sub_2: { status: "active" }, sub_1: { status: "canceled" } });
    await applyStripeEvent(checkoutCompleted("user-a", "sub_2"), w.deps);
    const outcome = await applyStripeEvent(subEvent("deleted", "canceled", "sub_1"), w.deps);
    expect(outcome).toContain("ignored");
    expect((await w.plan("user-a")).plan).toBe("plus");
  });

  it("an event for an unknown customer changes nobody", async () => {
    const w = world();
    const outcome = await applyStripeEvent(subEvent("updated", "active", "sub_9", "cus_9"), w.deps);
    expect(outcome).toContain("ignored");
    expect(w.rows.size).toBe(0);
  });

  it("owner accounts keep free Plus whatever Stripe says", async () => {
    const w = world({ sub_1: { status: "canceled" } });
    await applyStripeEvent(checkoutCompleted("owner"), w.deps);
    await applyStripeEvent(subEvent("deleted", "canceled"), w.deps);
    await applyStripeEvent(
      { type: "invoice.payment_failed", data: { object: { customer: "cus_1", subscription: "sub_1" } } },
      w.deps,
    );
    const state = await w.plan("owner", true);
    expect(state.plan).toBe("plus");
    expect(state.complimentary).toBe(true);
  });
});

describe("Plus checkout prices", () => {
  it("uses a saved Stripe price only when it is exactly CA$9.99/month or CA$79/year", () => {
    const month = { id: "price_m", currency: "cad", unit_amount: 999, recurring: { interval: "month" } };
    const year = { id: "price_y", currency: "cad", unit_amount: 7900, recurring: { interval: "year" } };
    expect(matchingPlusPriceId("month", [month, year])).toBe("price_m");
    expect(matchingPlusPriceId("year", [month, year])).toBe("price_y");
    expect(matchingPlusPriceId("month", [{ ...month, unit_amount: 1099 }])).toBeNull();
    expect(matchingPlusPriceId("month", [{ ...month, currency: "usd" }])).toBeNull();
    expect(matchingPlusPriceId("year", [month])).toBeNull();
    expect(matchingPlusPriceId("month", [{ ...month, active: false }])).toBeNull();
  });

  it("checkout is a CAD subscription with automatic tax, tied to the signed-in user", () => {
    const saved = plusCheckoutParams({ userId: "user-a", interval: "year", priceId: "price_y" });
    expect(saved["line_items[0][price]"]).toBe("price_y");
    expect(saved["automatic_tax[enabled]"]).toBe("true");
    expect(saved["adaptive_pricing[enabled]"]).toBe("false");
    expect(saved["client_reference_id"]).toBe("user-a");
    expect(saved["subscription_data[metadata][user_id]"]).toBe("user-a");
    const inline = plusCheckoutParams({ userId: "user-a", interval: "month" });
    expect(inline["line_items[0][price_data][currency]"]).toBe("cad");
    expect(inline["line_items[0][price_data][unit_amount]"]).toBe(String(PLUS_PRICES.month.amountCents));
    expect(PLUS_PRICES.month.amountCents).toBe(999);
    expect(PLUS_PRICES.year.amountCents).toBe(7900);
  });
});
