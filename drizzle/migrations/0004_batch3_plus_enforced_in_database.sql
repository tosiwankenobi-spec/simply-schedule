CREATE OR REPLACE FUNCTION public.chronos_has_plus(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_user IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM public.chronos_subscriptions s
      WHERE s.user_id = p_user AND s.status IN ('active', 'trialing', 'past_due')
    )
    OR EXISTS (
      SELECT 1
      FROM auth.users u
      JOIN public.chronos_plus_grants g ON g.email = lower(btrim(u.email))
      WHERE u.id = p_user AND u.email_confirmed_at IS NOT NULL
    )
  );
$$;
REVOKE ALL ON FUNCTION public.chronos_has_plus(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chronos_has_plus(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.chronos_require_plus_household()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Server-side (service role) writes carry no signed-in user and are trusted.
  IF auth.uid() IS NOT NULL AND NOT public.chronos_has_plus(auth.uid()) THEN
    RAISE EXCEPTION 'Household sharing is part of Chronos-V Plus. See Pricing to upgrade. Export, delete and disconnect stay free.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.chronos_require_plus_household() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER households_require_plus BEFORE INSERT ON public.households
  FOR EACH ROW EXECUTE FUNCTION public.chronos_require_plus_household();
CREATE TRIGGER household_members_require_plus BEFORE INSERT ON public.household_members
  FOR EACH ROW EXECUTE FUNCTION public.chronos_require_plus_household();
CREATE TRIGGER household_invites_require_plus BEFORE INSERT ON public.household_invites
  FOR EACH ROW EXECUTE FUNCTION public.chronos_require_plus_household();

CREATE OR REPLACE FUNCTION public.chronos_require_plus_sharing()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.household_id IS NOT NULL
     AND COALESCE(NEW.household_visibility, 'private') <> 'private'
     AND (TG_OP = 'INSERT'
          OR NEW.household_id IS DISTINCT FROM OLD.household_id
          OR NEW.household_visibility IS DISTINCT FROM OLD.household_visibility)
     AND auth.uid() IS NOT NULL
     AND NOT public.chronos_has_plus(auth.uid()) THEN
    RAISE EXCEPTION 'Household sharing is part of Chronos-V Plus. See Pricing to upgrade. Export, delete and disconnect stay free.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.chronos_require_plus_sharing() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER appointments_require_plus_sharing
  BEFORE INSERT OR UPDATE OF household_id, household_visibility ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.chronos_require_plus_sharing();

CREATE OR REPLACE FUNCTION public.chronos_require_plus_learning()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.enabled IS TRUE
     AND (TG_OP = 'INSERT' OR OLD.enabled IS DISTINCT FROM TRUE)
     AND auth.uid() IS NOT NULL
     AND NOT public.chronos_has_plus(auth.uid()) THEN
    RAISE EXCEPTION 'Replanning that learns from your decisions is part of Chronos-V Plus. See Pricing to upgrade. Export, delete and disconnect stay free.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.chronos_require_plus_learning() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER learning_settings_require_plus
  BEFORE INSERT OR UPDATE OF enabled ON public.learning_settings
  FOR EACH ROW EXECUTE FUNCTION public.chronos_require_plus_learning();