-- Eventia : correctifs de production du 11 décembre 2026.
-- Pré-requis : base existante avec les migrations invitations, 022_eventia_acquisition.sql
-- et 023_eventia_acquisition_updates.sql déjà installées. Les schémas auth/public,
-- les rôles anon/authenticated/service_role, public.is_super_admin(), public.users,
-- public.events, public.guests, public.rsvps et les tables acquisition doivent exister.
-- Les colonnes users.role et events.guest_limit/is_blocked/payment_note sont requises.
-- Exécuter ce fichier dans le SQL Editor Supabase avec le rôle propriétaire postgres.
-- Une seule transaction : toute erreur annule le lot ; ne pas lancer les anciens resets.
-- Ce lot est additif : son application ne supprime ni demande, ni invité, ni prospect.
-- Une suppression admin ultérieure efface la demande et son historique par cascade ;
-- la fiche du prospect et ses coordonnées restent conservées en base.
-- Chaque bloc source ci-dessous reprend intégralement le fichier de migration indiqué.

BEGIN;

-- BEGIN SOURCE: 024_admin_field_protection.sql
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
-- END SOURCE: 024_admin_field_protection.sql

-- BEGIN SOURCE: 025_request_deletion.sql
-- The existing "Admins manage service requests" RLS policy restricts every
-- operation to public.is_super_admin(). Activities are removed by the existing
-- request_id ON DELETE CASCADE; acquisition_leads are deliberately retained.
GRANT DELETE ON public.service_requests TO authenticated;

NOTIFY pgrst, 'reload schema';
-- END SOURCE: 025_request_deletion.sql

-- BEGIN SOURCE: 026_invitation_rsvp_safety.sql
-- Les RPC publics respectent le blocage de l'invitation. Une réponse seule
-- conserve les effectifs du foyer lorsque les paramètres sont omis ou NULL.

CREATE OR REPLACE FUNCTION public.lookup_guest_by_token(p_token text)
RETURNS TABLE (
  id uuid,
  event_id uuid,
  name text,
  status text,
  adults integer,
  children integer,
  token text,
  table_number text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
SET row_security = off
AS $$
  SELECT g.id, g.event_id, g.name, g.status, g.adults, g.children, g.token, g.table_number
  FROM public.guests AS g
  JOIN public.events AS e ON e.id = g.event_id
  WHERE p_token IS NOT NULL
    AND btrim(p_token) <> ''
    AND g.token = p_token
    AND e.is_published = true
    AND NOT coalesce(e.is_blocked, false);
$$;

CREATE OR REPLACE FUNCTION public.submit_guest_rsvp(
  p_token text,
  p_status text,
  p_adults integer DEFAULT NULL,
  p_children integer DEFAULT NULL,
  p_message text DEFAULT NULL
)
RETURNS TABLE (guest_name text, guest_status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
SET row_security = off
AS $$
DECLARE
  guest_row public.guests%ROWTYPE;
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('confirmed', 'declined') THEN
    RAISE EXCEPTION 'INVALID_STATUS' USING ERRCODE = 'check_violation';
  END IF;

  -- Garder le traitement des valeurs explicites des versions précédentes.
  IF p_adults IS NOT NULL AND (p_adults < 0 OR p_adults > 20) THEN
    p_adults := 1;
  END IF;
  IF p_children IS NOT NULL AND (p_children < 0 OR p_children > 20) THEN
    p_children := 0;
  END IF;
  IF p_message IS NOT NULL THEN
    p_message := left(p_message, 500);
  END IF;

  SELECT g.* INTO guest_row
  FROM public.guests AS g
  WHERE g.token = p_token
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'GUEST_NOT_FOUND' USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.events AS e
    WHERE e.id = guest_row.event_id
      AND e.is_published = true
      AND NOT coalesce(e.is_blocked, false)
  ) THEN
    RAISE EXCEPTION 'EVENT_NOT_PUBLISHED' USING ERRCODE = 'insufficient_privilege';
  END IF;

  p_adults := coalesce(p_adults, guest_row.adults, 1);
  p_children := coalesce(p_children, guest_row.children, 0);

  UPDATE public.guests AS g
  SET status = p_status,
      adults = p_adults,
      children = p_children,
      message = coalesce(p_message, g.message),
      updated_at = now()
  WHERE g.id = guest_row.id;

  BEGIN
    INSERT INTO public.rsvps (event_id, guest_id, status, adults, children, message)
    VALUES (guest_row.event_id, guest_row.id, p_status, p_adults, p_children, p_message);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN QUERY SELECT guest_row.name::text, p_status::text;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_guest_drinks(p_token text, p_drinks text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
SET row_security = off
AS $$
DECLARE
  guest_row public.guests%ROWTYPE;
  clean text;
BEGIN
  IF p_token IS NULL OR btrim(p_token) = '' THEN
    RAISE EXCEPTION 'GUEST_NOT_FOUND' USING ERRCODE = 'no_data_found';
  END IF;

  clean := left(regexp_replace(coalesce(p_drinks, ''), '[^a-zA-Z0-9,_-]', '', 'g'), 400);
  SELECT g.* INTO guest_row FROM public.guests AS g WHERE g.token = p_token;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'GUEST_NOT_FOUND' USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.events AS e
    WHERE e.id = guest_row.event_id
      AND e.is_published = true
      AND NOT coalesce(e.is_blocked, false)
  ) THEN
    RAISE EXCEPTION 'EVENT_NOT_PUBLISHED' USING ERRCODE = 'insufficient_privilege';
  END IF;

  UPDATE public.guests AS g
  SET drink_preferences = nullif(clean, ''), updated_at = now()
  WHERE g.id = guest_row.id;
END;
$$;

-- L'ancienne variante à un argument ne doit pas contourner ce contrôle.
DROP FUNCTION IF EXISTS public.list_event_guestbook(text);
CREATE OR REPLACE FUNCTION public.list_event_guestbook(p_slug text, p_limit integer DEFAULT 3)
RETURNS TABLE (guest_name text, message text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
SET row_security = off
AS $$
  SELECT g.name, left(btrim(g.message), 280)
  FROM public.guests AS g
  JOIN public.events AS e ON e.id = g.event_id
  WHERE e.slug = p_slug
    AND e.is_published = true
    AND NOT coalesce(e.is_blocked, false)
    AND g.message IS NOT NULL
    AND btrim(g.message) <> ''
    AND g.status = 'confirmed'
  ORDER BY g.updated_at DESC
  LIMIT least(greatest(coalesce(p_limit, 3), 1), 500);
$$;

REVOKE ALL ON FUNCTION public.lookup_guest_by_token(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.submit_guest_rsvp(text, text, integer, integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_guest_drinks(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.list_event_guestbook(text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_guest_by_token(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_guest_rsvp(text, text, integer, integer, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_guest_drinks(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_event_guestbook(text, integer) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
-- END SOURCE: 026_invitation_rsvp_safety.sql

COMMIT;
