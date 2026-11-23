ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS view_count integer NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.record_invitation_view(p_slug text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
SET row_security = off
AS $$
BEGIN
  UPDATE public.events
  SET view_count = COALESCE(view_count, 0) + 1
  WHERE slug = p_slug
    AND is_published = true
    AND COALESCE(is_blocked, false) = false;
END;
$$;

REVOKE ALL ON FUNCTION public.record_invitation_view(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_invitation_view(text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
