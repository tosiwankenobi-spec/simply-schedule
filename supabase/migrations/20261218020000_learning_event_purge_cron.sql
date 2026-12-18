-- Re-assert the learning-event retention purge job, idempotently.
-- The original schedule (20260906120426) ran cron.schedule unguarded, so
-- on databases where pg_cron was unavailable at that point the whole
-- statement could fail / the job could be missing while the 180-day
-- retention promise stayed in the privacy copy. Safe to re-run: any
-- existing job of the same name is replaced with the same definition.
-- No secrets, no new tables; deletion only of rows past retention.

CREATE INDEX IF NOT EXISTS learning_events_created_at_idx
  ON public.learning_events (created_at);

DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'chronos_v_purge_learning_events') THEN
    PERFORM cron.unschedule('chronos_v_purge_learning_events');
  END IF;

  PERFORM cron.schedule(
    'chronos_v_purge_learning_events',
    '17 3 * * *',
    $job$DELETE FROM public.learning_events WHERE created_at < now() - interval '180 days'$job$
  );
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'chronos_v_purge_learning_events cron job not scheduled: %', SQLERRM;
END $$;
