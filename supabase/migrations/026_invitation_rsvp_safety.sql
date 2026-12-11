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
