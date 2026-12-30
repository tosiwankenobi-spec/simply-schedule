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
- The shared Google connection (Calendar and Gmail) is gated by `sharedGoogleAllowed` / `assertSharedGoogle` (src/lib/shared-google.server.ts) in every server path that uses it. Why: it is one workspace connection, so an ungated path copies the owner's data into other accounts.
- Background calendar sync, retry backoff and the sync status all live in `SyncProvider` (src/components/SyncProvider.tsx) with rules in src/lib/sync-health.ts; pages start a sync through `useSync()`, never their own timer. Why: one loop, one honest state on every page.
- Booking reminder emails are sent by the scheduled sweep (src/lib/booking-reminders.server.ts): claim the reminder column first, send with a per-booking idempotency key, release the claim on failure. Why: retries must never send a guest the same email twice.

