-- Scheduled push reminder sweep: pg_cron + pg_net, no paid scheduler.
-- Idempotent: safe to re-run.
--
-- pg_cron POSTs to https://verolane.online/api/cron/push-reminders
-- every 5 minutes with the secret from chronos_cron_config (generated
-- here, service-role only, never in the repo). The route verifies it
-- fail-closed; CRON_SECRET in Lovable secrets overrides if ever set.
-- buildDue fires reminders inside a 15-minute window, so a 5-minute
-- cadence cannot miss one, and notification_log dedupe keys make
-- cron/in-app sweep races idempotent.

-- Remember each user's timezone (saved by the in-app sweep) so the
-- server sweep can honour quiet hours while the app is closed.
ALTER TABLE public.notification_prefs
  ADD COLUMN IF NOT EXISTS timezone text
  CHECK (timezone IS NULL OR char_length(timezone) BETWEEN 1 AND 100);

CREATE TABLE IF NOT EXISTS public.chronos_cron_config (
  id integer PRIMARY KEY CHECK (id = 1),
  secret text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.chronos_cron_config FROM PUBLIC;
REVOKE ALL ON public.chronos_cron_config FROM anon;
REVOKE ALL ON public.chronos_cron_config FROM authenticated;
GRANT ALL ON public.chronos_cron_config TO service_role;
ALTER TABLE public.chronos_cron_config ENABLE ROW LEVEL SECURITY;

INSERT INTO public.chronos_cron_config (id, secret)
VALUES (1, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
ON CONFLICT (id) DO NOTHING;

-- Schedule the sweep. Wrapped so a database without pg_net/pg_cron
-- permission still applies the rest of the migration; the route then
-- simply stays uncalled (and 503/401s unauthenticated probes) until
-- the job is created manually — see docs/push-reminders-cron.md.
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_net;
  CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'chronos_v_push_reminders') THEN
    PERFORM cron.unschedule('chronos_v_push_reminders');
  END IF;

  PERFORM cron.schedule(
    'chronos_v_push_reminders',
    '*/5 * * * *',
    $job$
    SELECT net.http_post(
      url := 'https://verolane.online/api/cron/push-reminders',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-chronos-cron-secret',
        (SELECT secret FROM public.chronos_cron_config WHERE id = 1)
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 60000
    )
    $job$
  );
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'chronos_v_push_reminders cron job not scheduled: %', SQLERRM;
END $$;
