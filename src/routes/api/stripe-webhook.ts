import { createFileRoute } from "@tanstack/react-router";

/**
 * Stripe webhook for Chronos-V Plus.
 *
 * Configure in Stripe (Jeff step, see release checklist):
 *   Endpoint: https://verolane.online/api/stripe-webhook
 *   Events: checkout.session.completed,
 *           customer.subscription.created / updated / deleted,
 *           invoice.payment_failed, invoice.paid
 *   Signing secret -> Lovable secret STRIPE_WEBHOOK_SECRET (name only).
 *
 * Until that secret exists this route returns 503 and Stripe retries
 * later; no plan changes happen without a verified signature.
 */
export const Route = createFileRoute("/api/stripe-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { webhookConfigured, verifyStripeWebhook, applyStripeEvent } =
          await import("@/lib/billing.server");
        if (!webhookConfigured()) {
          return Response.json(
            { error: "Webhook not configured yet." },
            { status: 503 },
          );
        }
        const payload = await request.text();
        const signature = request.headers.get("stripe-signature");
        if (!verifyStripeWebhook(payload, signature)) {
          return Response.json({ error: "Invalid signature." }, { status: 400 });
        }
        let event: unknown;
        try {
          event = JSON.parse(payload);
        } catch {
          return Response.json({ error: "Invalid JSON." }, { status: 400 });
        }
        try {
          const outcome = await applyStripeEvent(event as never);
          return Response.json({ received: true, outcome });
        } catch (error) {
          // 500 so Stripe retries; plan sync must not be lost silently.
          console.error("Stripe webhook sync failed", error);
          return Response.json({ error: "Sync failed; retry." }, { status: 500 });
        }
      },
      GET: async () =>
        Response.json({
          ok: true,
          service: "chronos-v stripe webhook",
          note: "POST only; Stripe signature required.",
        }),
    },
  },
});
