ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS guest_timezone text,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'confirmed',
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS reminder_24h_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS reminder_1h_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS reminder_last_error text,
  ADD COLUMN IF NOT EXISTS no_show_at timestamptz,
  ADD COLUMN IF NOT EXISTS no_show_email_state text,
  ADD COLUMN IF NOT EXISTS no_show_email_at timestamptz,
  ADD COLUMN IF NOT EXISTS rebook_token_hash text;

ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_status_check CHECK (status IN ('confirmed','cancelled','no_show'));
ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_no_show_email_state_check
  CHECK (no_show_email_state IS NULL OR no_show_email_state IN ('sending','sent','suppressed','failed','no_link'));
CREATE UNIQUE INDEX IF NOT EXISTS bookings_rebook_token_hash_key
  ON public.bookings (rebook_token_hash) WHERE rebook_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS bookings_status_starts_at_idx ON public.bookings (status, starts_at);

CREATE TABLE public.onboarding_checklist (
  user_id uuid PRIMARY KEY,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  dismissed_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.onboarding_checklist TO authenticated;
GRANT ALL ON public.onboarding_checklist TO service_role;
ALTER TABLE public.onboarding_checklist ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read own onboarding checklist" ON public.onboarding_checklist
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "Users create own onboarding checklist" ON public.onboarding_checklist
  FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "Users update own onboarding checklist" ON public.onboarding_checklist
  FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE TABLE public.chronos_shared_google_accounts (
  email text PRIMARY KEY,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.chronos_shared_google_accounts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.chronos_shared_google_accounts TO service_role;
ALTER TABLE public.chronos_shared_google_accounts ENABLE ROW LEVEL SECURITY;
INSERT INTO public.chronos_shared_google_accounts (email, reason) VALUES
  ('tosiwankenobi@gmail.com', 'Owner of the shared Google connection'),
  ('jeff@verolane.ca', 'Owner of the shared Google connection')
ON CONFLICT (email) DO NOTHING;