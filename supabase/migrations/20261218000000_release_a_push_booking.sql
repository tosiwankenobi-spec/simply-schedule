-- Release block A: web push subscriptions + private booking links.
-- Idempotent: safe to re-run.

-- VAPID keypair, self-provisioned by the server on first use.
-- Service-role only: no grants or policies for anon/authenticated.
CREATE TABLE IF NOT EXISTS public.push_server_config (
  id integer PRIMARY KEY CHECK (id = 1),
  public_key text NOT NULL,
  private_jwk jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.push_server_config FROM PUBLIC;
REVOKE ALL ON public.push_server_config FROM anon;
REVOKE ALL ON public.push_server_config FROM authenticated;
GRANT ALL ON public.push_server_config TO service_role;
ALTER TABLE public.push_server_config ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx
  ON public.push_subscriptions (user_id);
REVOKE ALL ON public.push_subscriptions FROM PUBLIC;
REVOKE ALL ON public.push_subscriptions FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated;
GRANT ALL ON public.push_subscriptions TO service_role;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Users manage own push subscriptions"
  ON public.push_subscriptions FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.booking_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  title text NOT NULL,
  duration_min integer NOT NULL DEFAULT 30 CHECK (duration_min BETWEEN 10 AND 240),
  buffer_min integer NOT NULL DEFAULT 10 CHECK (buffer_min BETWEEN 0 AND 120),
  days_ahead integer NOT NULL DEFAULT 14 CHECK (days_ahead BETWEEN 1 AND 60),
  work_start_min integer NOT NULL DEFAULT 540 CHECK (work_start_min BETWEEN 0 AND 1439),
  work_end_min integer NOT NULL DEFAULT 1020 CHECK (work_end_min BETWEEN 1 AND 1440),
  tz_offset_min integer NOT NULL DEFAULT 0 CHECK (tz_offset_min BETWEEN -900 AND 900),
  enabled boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS booking_links_user_idx ON public.booking_links (user_id);
REVOKE ALL ON public.booking_links FROM PUBLIC;
REVOKE ALL ON public.booking_links FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.booking_links TO authenticated;
GRANT ALL ON public.booking_links TO service_role;
ALTER TABLE public.booking_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own booking links" ON public.booking_links;
CREATE POLICY "Users manage own booking links"
  ON public.booking_links FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  link_id uuid NOT NULL REFERENCES public.booking_links(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  appointment_id uuid,
  guest_name text NOT NULL,
  guest_email text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (link_id, starts_at)
);
CREATE INDEX IF NOT EXISTS bookings_user_idx ON public.bookings (user_id, starts_at);
REVOKE ALL ON public.bookings FROM PUBLIC;
REVOKE ALL ON public.bookings FROM anon;
GRANT SELECT ON public.bookings TO authenticated;
GRANT ALL ON public.bookings TO service_role;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users read own bookings" ON public.bookings;
CREATE POLICY "Users read own bookings"
  ON public.bookings FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);
