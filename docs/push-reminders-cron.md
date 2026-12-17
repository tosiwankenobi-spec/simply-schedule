# Push reminder sweep (scheduled)

Reminders used to fire only while the app was open (the in-app bell
sweep). Since 2026-12-17 a server sweep runs every 5 minutes so web
push arrives with the app closed. **No paid scheduler**: Supabase
pg_cron + pg_net (already available on the project; the learning-data
purge uses pg_cron too).

## How it works

- Migration `20261218010000_push_reminder_cron.sql`:
  - `notification_prefs.timezone` — saved by the in-app sweep from the
    device, so the server can honour quiet hours per user (falls back
    to the timezone on the user's appointments, then UTC).
  - `chronos_cron_config` — service-role-only table holding a random
    cron secret generated in the database. It is never in the repo or
    chat. `CRON_SECRET` in Lovable secrets overrides it if set (then
    the pg_cron job header must be updated to match).
  - pg_cron job `chronos_v_push_reminders`, `*/5 * * * *`, POSTs to
    `https://verolane.online/api/cron/push-reminders` with header
    `x-chronos-cron-secret`. Scheduling is wrapped in an exception
    handler: if pg_net/pg_cron is unavailable the rest of the
    migration still applies and a warning is raised.
- `POST /api/cron/push-reminders` (`src/routes/api/cron/push-reminders.ts`)
  verifies the secret fail-closed: unconfigured → 503, wrong → 401,
  no sweep either way. `GET` returns a harmless service note.
- `src/lib/push-reminder-sweep.server.ts` sweeps every user with a
  push subscription (bounded: 200 users/run, 20 reminders/user):
  same `buildDue` computation and `notification_log` dedupe keys as
  the in-app sweep, so cron/client races are idempotent; quiet hours,
  push/email preferences, and email digest behaviour match. Task
  pushes carry Done/Snooze actions, appointments Navigate/Snooze
  (`public/chronos-sw.js` → `/notification-action`). Snoozed
  reminders are re-pushed once when the snooze expires (within 24h;
  claiming clears `snoozed_until`).

## Verify

- `curl https://verolane.online/api/cron/push-reminders` → 200 note.
- `curl -X POST https://verolane.online/api/cron/push-reminders` →
  401 (secret configured) or 503 (migration not applied yet). Never
  200 without the secret.
- Supabase SQL: `select jobname, schedule, active from cron.job
  where jobname = 'chronos_v_push_reminders';` and recent runs in
  `cron.job_run_details`; HTTP responses in `net._http_response`.
- End-to-end: subscribe to web push in Settings, create a task due
  soon / appointment with a short lead, close the app, wait for the
  next 5-minute boundary; use Done and Snooze on the notification
  and confirm the snoozed one re-arrives after 15 minutes.

## If the job did not schedule

Run the migration's `DO $$ ... $$` block manually in the Supabase SQL
editor (it is idempotent), or check Database → Extensions that
`pg_cron` and `pg_net` are enabled, then re-run it. Rotating the
secret: update the single `chronos_cron_config` row — the job reads
it on every run, no other change needed (unless `CRON_SECRET` env is
set, which takes precedence).
