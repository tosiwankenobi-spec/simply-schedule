<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Google native return routes are credential-free fallback routes until a documented broker-native exchange is available; never infer shared browser/WebView storage or transfer URL tokens.
- Keep authentication redirect validation in the browser-safe Google return helper so all auth destinations reject cross-origin redirects consistently.
- Plus entitlement is decided only in `getBillingState` (src/lib/billing.server.ts), including free grants from the service-role-only `chronos_plus_grants` table matched on the confirmed auth email; never gate Plus from browser state. Why: one server-side source of truth nobody can self-grant.
- Moving a calendar-linked event changes the provider first and the local row only after it succeeds (`moveGoogleEventTime`, `moveOutlookEventTime`). Why: the app must never show a move the provider refused.
- Google Calendar access is resolved only by `resolveGoogleCalendarAccess` (src/lib/google-access.server.ts): owner accounts get the shared workspace link, everyone else only their own per-user connection key; Gmail paths stay behind `assertSharedGoogle`. Why: the shared link must never reach a non-owner, and a per-user key is only read by its own user ID.
- Every Plus benefit is refused in its own server function with `requirePlus` / `assertCalendarConnectionAllowed` (src/lib/plus-gate.server.ts); export, delete, disconnect and privacy controls never call them. Why: hiding a button is not enforcement, and trust basics stay free.
- Background calendar sync, retry backoff and the sync status all live in `SyncProvider` (src/components/SyncProvider.tsx) with rules in src/lib/sync-health.ts; pages start a sync through `useSync()`, never their own timer. Why: one loop, one honest state on every page.
- Booking reminder emails are sent by the scheduled sweep (src/lib/booking-reminders.server.ts): claim the reminder column first, send with a per-booking idempotency key, release the claim on failure. Why: retries must never send a guest the same email twice.

- Plus checkout uses the saved Stripe prices found by lookup key (`PLUS_PRICE_LOOKUP_KEYS`), never hard-coded price IDs, with adaptive pricing off; the webhook (`applyStripeEvent`) writes Stripe's current copy of the subscription, not the event's. Why: checkout must match the pricing page, and events arrive twice or out of order.
- A Trades service-call page is an ordinary booking link with `booking_links.trades = true`; its services, travel buffer, branding, reminder switches and policy come from the owner's `trades_settings` row through src/lib/trades.ts, never from the link. Why: existing links must keep working unchanged, and one set of rules drives the page, the slot check and the emails.
