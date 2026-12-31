CREATE TABLE public.trades_settings (
  user_id uuid PRIMARY KEY,
  business_name text NOT NULL DEFAULT '',
  logo_url text,
  phone text,
  intro text NOT NULL DEFAULT '',
  service_area text NOT NULL DEFAULT '',
  radius_km integer,
  communities text[] NOT NULL DEFAULT '{}',
  travel_buffer_min integer NOT NULL DEFAULT 30 CHECK (travel_buffer_min IN (0, 15, 30, 45, 60)),
  email_confirmation boolean NOT NULL DEFAULT true,
  email_day_before boolean NOT NULL DEFAULT true,
  email_morning_of boolean NOT NULL DEFAULT true,
  timezone text NOT NULL DEFAULT 'America/Regina',
  policy_text text NOT NULL DEFAULT 'Please give us as much notice as you can if you need to reschedule. Missed appointments may affect future booking priority.',
  templates jsonb NOT NULL DEFAULT '[{"id":"standard","name":"Standard clean","durationMin":120,"enabled":true},{"id":"deep","name":"Deep clean","durationMin":240,"enabled":true},{"id":"move-out","name":"Move-out clean","durationMin":300,"enabled":true},{"id":"recurring","name":"Recurring clean","durationMin":120,"enabled":true}]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trades_settings TO authenticated;
GRANT ALL ON public.trades_settings TO service_role;
ALTER TABLE public.trades_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own trades settings: read" ON public.trades_settings FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE POLICY "Own trades settings: add" ON public.trades_settings FOR INSERT TO authenticated WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Own trades settings: change" ON public.trades_settings FOR UPDATE TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Own trades settings: remove" ON public.trades_settings FOR DELETE TO authenticated USING (user_id = (select auth.uid()));
CREATE TRIGGER trades_settings_set_updated_at BEFORE UPDATE ON public.trades_settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.booking_links ADD COLUMN trades boolean NOT NULL DEFAULT false;

ALTER TABLE public.bookings
  ADD COLUMN guest_phone text,
  ADD COLUMN service_address text,
  ADD COLUMN service_name text,
  ADD COLUMN service_duration_min integer,
  ADD COLUMN reminder_morning_sent_at timestamptz;