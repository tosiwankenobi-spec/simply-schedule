# Chronos-V Plus billing (Stripe)

Shipped in code 2026-12-17. **No live charge has been made.** Checkout
stays gracefully disabled ("Plus checkout opens soon" on /pricing)
until Jeff completes the Stripe steps below.

## What exists

- `/pricing` — Free vs Plus (CA$9.99/month, CA$79/year), checkout and
  billing-portal buttons, plain-language billing terms.
- `src/lib/billing.ts` — prices, free/Plus gating, AI daily caps
  (free 30, Plus 500). Export, delete, disconnect, privacy controls,
  and support are in `NEVER_PAYWALLED` and always allowed.
- `src/lib/billing.server.ts` — Stripe HTTP API (no SDK, Vocalis
  pattern), inline `price_data` (no dashboard Product/Price needed),
  webhook signature verification, plan sync, AI usage recording.
- `src/routes/api/stripe-webhook.ts` — `POST /api/stripe-webhook`.
  Returns 503 until `STRIPE_WEBHOOK_SECRET` exists; rejects bad
  signatures with 400; returns 500 on sync failure so Stripe retries.
- Migration `20261217180000_chronos_plus_billing.sql` —
  `chronos_subscriptions` (users read own row; service-role writes
  only) and `chronos_ai_usage` + `chronos_record_ai_use` RPC.
  Reads degrade to the free plan if the table is not migrated yet.

AI caps are enforced (2026-12-17): `assertAiUseAllowed` in
`billing.server.ts` records one action before every AI request —
planner (optimize day / plan task / plan week), natural-language
capture, appointment parsing, daily briefing, and Smart Inbox (one
action per email extracted, Gmail and Outlook; a scan that hits the
cap returns the suggestions found so far with a plain-language
warning). Refusals are fail-closed: if usage recording is
unavailable (e.g. the billing migration has not applied yet) the AI
action is refused with a friendly message instead of spending
Lovable credits uncapped. Plan reads still degrade to Free when the
billing tables are missing, and /pricing keeps showing "Plus
checkout opens soon" until Stripe secrets exist. Non-AI features,
export, delete, and disconnect are never capped.

Plan mapping: `active` / `trialing` / `past_due` (grace during Stripe
retries) → Plus; anything else → Free. A billing problem never deletes
user data.

## Jeff steps to turn checkout on (identity/payment — Jeff only)

1. Stripe Dashboard (the existing Verolane account) → Developers →
   API keys. Prefer a **restricted key** with write access to Checkout
   Sessions, Billing Portal Sessions, Customers, and Subscriptions.
   In Lovable → project secrets, add it as `STRIPE_SECRET_KEY`
   (paste the value only into Lovable, never into chat or the repo).
2. Stripe Dashboard → Developers → Webhooks → Add endpoint:
   - URL: `https://verolane.online/api/stripe-webhook`
   - Events: `checkout.session.completed`,
     `customer.subscription.created`, `customer.subscription.updated`,
     `customer.subscription.deleted`, `invoice.payment_failed`
   - Copy the endpoint's signing secret into Lovable secrets as
     `STRIPE_WEBHOOK_SECRET`.
3. Stripe Dashboard → Settings → Billing → Customer portal: enable it
   (allow cancel at period end + payment-method updates), or the
   "Manage or cancel billing" button will error.
4. Publish the Lovable project so the new secrets are live, then open
   https://verolane.online/pricing signed in and confirm the checkout
   buttons appear (they replace the "opens soon" note).
5. First real purchase is Jeff's call: use a real card only when ready
   to prove end-to-end (checkout → webhook → Plus on /pricing →
   portal cancel). Test mode first is fine: swap in test keys, run
   Stripe's test card, then swap back — keys live only in Lovable.

## Tax note

Automatic tax is **not** enabled in checkout (same as Vocalis/store).
Until GST/HST collection is decided and configured in Stripe, prices
are charged as shown and tax remittance is Jeff's responsibility.
Enabling Stripe Tax later is a dashboard + one checkout parameter
change; do it deliberately, not silently.

## Android / Play note

Plus is sold on the web only. Do not add in-app purchase links inside
the Android app without checking current Google Play payments policy
(digital subscriptions sold in-app generally require Play Billing).
The pricing page is reachable in the app's WebView today; before Play
production, decide: keep web-only checkout with Play-policy review, or
add Play Billing as a second rail.
