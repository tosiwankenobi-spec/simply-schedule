-- Complimentary Chronos-V Plus grants (no Stripe subscription, no charge).
-- Read only by server code with the service role after it has verified the
-- caller's confirmed email. Browser roles get no privileges and no policies,
-- so nobody can grant themselves Plus.
CREATE TABLE public.chronos_plus_grants (
  email text PRIMARY KEY CHECK (email = lower(btrim(email)) AND email <> ''),
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON public.chronos_plus_grants FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.chronos_plus_grants TO service_role;

ALTER TABLE public.chronos_plus_grants ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.chronos_plus_grants IS
  'Accounts that receive Chronos-V Plus free of charge. Service-role only; matched against the confirmed sign-in email.';

INSERT INTO public.chronos_plus_grants (email, reason) VALUES
  ('tosiwankenobi@gmail.com', 'Owner — grandfathered free Plus'),
  ('jeff@verolane.ca', 'Owner — grandfathered free Plus');