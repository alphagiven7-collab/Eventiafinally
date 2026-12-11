-- Additive guards: RLS limits rows, these triggers also protect admin-only columns.
-- No data is changed, and this migration does not grant any browser service-role access.
-- SECURITY INVOKER keeps current_user equal to the real SQL caller. Existing guarded
-- admin RPCs / auth triggers still work when their SECURITY DEFINER owner is postgres.

CREATE OR REPLACE FUNCTION public.protect_user_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  protected_change boolean;
BEGIN
  IF current_user IN ('postgres', 'supabase_admin', 'service_role') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    protected_change := NEW.role IS DISTINCT FROM 'organizer';
  ELSE
    protected_change := NEW.role IS DISTINCT FROM OLD.role;
  END IF;

  -- Read the existing role before this row changes: self-promotion is never enough.
  IF protected_change THEN
    IF auth.uid() IS NULL OR NOT public.is_super_admin() THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_ROLE_REQUIRED';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS users_protect_role ON public.users;
CREATE TRIGGER users_protect_role
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.protect_user_role();

CREATE OR REPLACE FUNCTION public.protect_event_admin_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  protected_change boolean;
BEGIN
  IF current_user IN ('postgres', 'supabase_admin', 'service_role') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- NULL is the legacy/default trial limit; the guest insertion guard treats it as 3.
    protected_change := (NEW.guest_limit IS NOT NULL AND NEW.guest_limit <> 3)
      OR COALESCE(NEW.is_blocked, false)
      OR NEW.payment_note IS NOT NULL;
  ELSE
    -- Existing paid limits survive ordinary owner updates without admin intervention.
    protected_change := NEW.guest_limit IS DISTINCT FROM OLD.guest_limit
      OR NEW.is_blocked IS DISTINCT FROM OLD.is_blocked
      OR NEW.payment_note IS DISTINCT FROM OLD.payment_note;
  END IF;

  IF protected_change THEN
    IF auth.uid() IS NULL OR NOT public.is_super_admin() THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_EVENT_FIELDS_REQUIRED';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS events_protect_admin_fields ON public.events;
CREATE TRIGGER events_protect_admin_fields
  BEFORE INSERT OR UPDATE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.protect_event_admin_fields();

REVOKE ALL ON FUNCTION public.protect_user_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.protect_event_admin_fields() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.protect_user_role() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.protect_event_admin_fields() TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
