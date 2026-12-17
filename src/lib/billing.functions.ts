import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { FREE_BILLING_STATE, type BillingState } from "./billing";

export type { BillingState } from "./billing";

/**
 * Public availability check for the pricing page. Returns only whether
 * checkout is configured — never any secret value. When Stripe secrets
 * are not set in Lovable yet, the page says Plus opens soon instead of
 * offering a checkout that would fail.
 */
export const getBillingAvailability = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ checkoutConfigured: boolean }> => {
    const { stripeConfigured } = await import("./billing.server");
    return { checkoutConfigured: stripeConfigured() };
  },
);

/** Signed-in user's plan state. Degrades to free, never throws. */
export const getMyBillingState = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<BillingState> => {
    try {
      const { getBillingState } = await import("./billing.server");
      return await getBillingState(context.userId);
    } catch (error) {
      console.error("Billing state failed, defaulting to free", error);
      return FREE_BILLING_STATE;
    }
  });

export const createPlusCheckoutSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ interval: z.enum(["month", "year"]) }))
  .handler(async ({ data, context }): Promise<{ url: string }> => {
    const { createPlusCheckout } = await import("./billing.server");
    const email =
      typeof context.claims?.email === "string" ? context.claims.email : null;
    return createPlusCheckout({
      userId: context.userId,
      email,
      interval: data.interval,
    });
  });

export const createBillingPortalSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ url: string }> => {
    const { createBillingPortal } = await import("./billing.server");
    return createBillingPortal({ userId: context.userId });
  });
