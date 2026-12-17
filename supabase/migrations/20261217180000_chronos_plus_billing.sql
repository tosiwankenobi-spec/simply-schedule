-- Chronos-V Plus billing state + AI fair-use usage.
-- Written only by the Stripe webhook / server code using the service
-- role. Signed-in users can read their own row; they cannot grant
-- themselves Plus. Deleting the account cascades both tables away.

CREATE TABLE IF NOT EXISTS public.chronos_subscriptions (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  plan text NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'plus')),
  status text NOT NULL DEFAULT 'none',
  stripe_customer_id text,
  stripe_subscription_id text,
  billing_interval text CHECK (billing_interval IN ('month', 'year')),
  current_period_end timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS chronos_subscriptions_customer_idx
  ON public.chronos_subscriptions (stripe_customer_id);

ALTER TABLE public.chronos_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read their own subscription" ON public.chronos_subscriptions;
CREATE POLICY "Users read their own subscription"
  ON public.chronos_subscriptions
  FOR SELECT
  USING ((SELECT auth.uid()) = user_id);

REVOKE ALL ON public.chronos_subscriptions FROM authenticated, anon;
GRANT SELECT ON public.chronos_subscriptions TO authenticated;

CREATE TABLE IF NOT EXISTS public.chronos_ai_usage (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  usage_day date NOT NULL,
  kind text NOT NULL,
  action_count integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, usage_day, kind)
);

ALTER TABLE public.chronos_ai_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read their own AI usage" ON public.chronos_ai_usage;
CREATE POLICY "Users read their own AI usage"
  ON public.chronos_ai_usage
  FOR SELECT
  USING ((SELECT auth.uid()) = user_id);

REVOKE ALL ON public.chronos_ai_usage FROM authenticated, anon;
GRANT SELECT ON public.chronos_ai_usage TO authenticated;

-- Atomically record one AI action; returns the user's total for the day
-- across all kinds. Service-role only (called from billing.server.ts).
CREATE OR REPLACE FUNCTION public.chronos_record_ai_use(
  p_user_id uuid,
  p_kind text,
  p_day date
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  total integer;
BEGIN
  INSERT INTO public.chronos_ai_usage (user_id, usage_day, kind, action_count)
  VALUES (p_user_id, p_day, p_kind, 1)
  ON CONFLICT (user_id, usage_day, kind)
  DO UPDATE SET action_count = public.chronos_ai_usage.action_count + 1;

  SELECT COALESCE(SUM(action_count), 0)::integer INTO total
  FROM public.chronos_ai_usage
  WHERE user_id = p_user_id AND usage_day = p_day;

  RETURN total;
END;
$$;

REVOKE ALL ON FUNCTION public.chronos_record_ai_use(uuid, text, date)
  FROM PUBLIC, authenticated, anon;
