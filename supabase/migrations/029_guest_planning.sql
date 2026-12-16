-- Private preparation only: deliberately unrelated to events, guest tokens and sending APIs.
BEGIN;
CREATE OR REPLACE FUNCTION public.valid_guest_plan(p jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE s jsonb; g jsonb; c jsonb; d date;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'object' OR pg_column_size(p) > 1048576
    OR (p - ARRAY['schedule','guests']) <> '{}'::jsonb
    OR jsonb_typeof(p->'schedule') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p->'guests') IS DISTINCT FROM 'array'
    OR jsonb_array_length(p->'schedule') > 3 OR jsonb_array_length(p->'guests') > 1000 THEN RETURN false; END IF;
  IF (SELECT count(DISTINCT x->>'ceremony') FROM jsonb_array_elements(p->'schedule') x) <> jsonb_array_length(p->'schedule') THEN RETURN false; END IF;
  FOR s IN SELECT * FROM jsonb_array_elements(p->'schedule') LOOP
    IF jsonb_typeof(s) <> 'object' OR (s - ARRAY['ceremony','date']) <> '{}'::jsonb
      OR s->>'ceremony' IS NULL OR s->>'ceremony' NOT IN ('customary','civil','religious')
      OR NOT (s ? 'date') THEN RETURN false; END IF;
    IF s->'date' <> 'null'::jsonb THEN
      IF jsonb_typeof(s->'date') <> 'string' OR s->>'date' !~ '^\d{4}-\d{2}-\d{2}$' THEN RETURN false; END IF;
      d := (s->>'date')::date;
      IF to_char(d, 'YYYY-MM-DD') <> s->>'date' THEN RETURN false; END IF;
    END IF;
  END LOOP;
  IF (SELECT count(DISTINCT x->>'id') FROM jsonb_array_elements(p->'guests') x) <> jsonb_array_length(p->'guests') THEN RETURN false; END IF;
  FOR g IN SELECT * FROM jsonb_array_elements(p->'guests') LOOP
    IF jsonb_typeof(g) <> 'object' OR (g - ARRAY['id','name','kind','people','group','phone','ceremonies']) <> '{}'::jsonb
      OR jsonb_typeof(g->'id') IS DISTINCT FROM 'string' OR g->>'id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      OR (g ? 'kind' AND (jsonb_typeof(g->'kind') IS DISTINCT FROM 'string' OR g->>'kind' NOT IN ('person','couple','family')))
      OR jsonb_typeof(g->'name') IS DISTINCT FROM 'string' OR char_length(btrim(g->>'name')) NOT BETWEEN 1 AND 100
      OR jsonb_typeof(g->'people') IS DISTINCT FROM 'number' OR g->>'people' !~ '^\d+$' OR (g->>'people')::integer NOT BETWEEN 1 AND 100
      OR jsonb_typeof(g->'group') IS DISTINCT FROM 'string' OR char_length(g->>'group') > 60
      OR jsonb_typeof(g->'phone') IS DISTINCT FROM 'string' OR char_length(g->>'phone') > 30 OR g->>'phone' !~ '^[+0-9\s().-]*$'
      OR jsonb_typeof(g->'ceremonies') IS DISTINCT FROM 'array' OR jsonb_array_length(g->'ceremonies') > 3 THEN RETURN false; END IF;
    IF (SELECT count(DISTINCT x) FROM jsonb_array_elements(g->'ceremonies') x) <> jsonb_array_length(g->'ceremonies') THEN RETURN false; END IF;
    FOR c IN SELECT * FROM jsonb_array_elements(g->'ceremonies') LOOP
      IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p->'schedule') x WHERE x->'ceremony' = c) THEN RETURN false; END IF;
    END LOOP;
  END LOOP;
  RETURN true;
EXCEPTION WHEN OTHERS THEN RETURN false;
END $$;

CREATE TABLE IF NOT EXISTS public.guest_plans (
  owner_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id uuid UNIQUE REFERENCES public.service_requests(id) ON DELETE SET NULL,
  document jsonb NOT NULL CHECK (public.valid_guest_plan(document)),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.guest_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.guest_plans FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.guest_plans TO authenticated;
DROP POLICY IF EXISTS "Owners and super admins read private planning" ON public.guest_plans;
CREATE POLICY "Owners and super admins read private planning" ON public.guest_plans FOR SELECT TO authenticated
  USING (owner_id = auth.uid() OR public.is_super_admin());

CREATE OR REPLACE FUNCTION public.save_guest_plan(p_document jsonb, p_expected_version integer, p_request_key uuid DEFAULT NULL)
RETURNS SETOF public.guest_plans LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off AS $$
DECLARE v_owner uuid := auth.uid(); v_existing public.guest_plans; v_request uuid;
BEGIN
  IF v_owner IS NULL THEN RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501'; END IF;
  IF NOT public.valid_guest_plan(p_document) OR p_expected_version IS NULL OR p_expected_version < 0 THEN
    RAISE EXCEPTION 'invalid_plan' USING ERRCODE = '22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_owner::text, 29));
  SELECT * INTO v_existing FROM public.guest_plans WHERE owner_id = v_owner FOR UPDATE;
  IF coalesce(v_existing.version, 0) <> p_expected_version THEN RAISE EXCEPTION 'plan_conflict' USING ERRCODE = '40001'; END IF;
  v_request := v_existing.request_id;
  -- The original random submission key is a short-lived claim capability, never a URL or public reference.
  IF p_request_key IS NOT NULL THEN
    SELECT id INTO v_request FROM public.service_requests
      WHERE idempotency_key = p_request_key AND submitted_at > now() - interval '24 hours';
    IF v_request IS NULL OR (v_existing.request_id IS NOT NULL AND v_existing.request_id <> v_request)
      OR EXISTS (SELECT 1 FROM public.guest_plans WHERE request_id = v_request AND owner_id <> v_owner)
      THEN RAISE EXCEPTION 'request_not_claimable' USING ERRCODE = '42501'; END IF;
  END IF;
  RETURN QUERY INSERT INTO public.guest_plans AS target (owner_id, request_id, document, version)
    VALUES (v_owner, v_request, p_document, 1)
    ON CONFLICT (owner_id) DO UPDATE SET document = excluded.document, request_id = excluded.request_id,
      version = target.version + 1, updated_at = now()
    RETURNING target.*;
END $$;
REVOKE ALL ON FUNCTION public.save_guest_plan(jsonb, integer, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_guest_plan(jsonb, integer, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.guest_planning_category(brief jsonb, invitations integer, unassigned integer, missing_phones integer)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE
    WHEN brief->>'planningGoal' = 'create' THEN 'prepare'
    WHEN brief->>'invitationSendTiming' IN ('this_week','two_to_four_weeks') THEN
      CASE WHEN (invitations IS NOT NULL AND invitations > 0 AND unassigned = 0 AND missing_phones = 0)
        OR (invitations IS NULL AND brief->>'guestListPreparation' = 'complete_with_phones') THEN 'prepare' ELSE 'accompany' END
    WHEN coalesce(brief->>'invitationSendTiming','') NOT IN ('later','one_to_three_months') THEN 'clarify'
    WHEN (invitations IS NOT NULL AND invitations > 0)
      OR (invitations IS NULL AND brief->>'guestListPreparation' IN ('few_names','almost_complete','complete_with_phones')) THEN 'organize_list'
    ELSE 'start_list' END
$$;
-- Invoker security preserves the existing admin-only policies on requests and leads.
CREATE OR REPLACE VIEW public.acquisition_planning_overview WITH (security_invoker = true) AS
SELECT sr.*, l.full_name, l.phone, l.phone_e164,
  p.updated_at AS list_updated_at, p.document->'schedule' AS list_schedule,
  coalesce(p.document->'schedule', CASE WHEN jsonb_typeof(sr.brief->'weddingSchedule') = 'array' THEN sr.brief->'weddingSchedule' END, '[]'::jsonb) AS effective_schedule,
  (SELECT min(x->>'date') FROM jsonb_array_elements(coalesce(p.document->'schedule', CASE WHEN jsonb_typeof(sr.brief->'weddingSchedule') = 'array' THEN sr.brief->'weddingSchedule' END, '[]'::jsonb)) x
    WHERE x->>'date' >= current_date::text) AS next_ceremony_date,
  CASE WHEN p.owner_id IS NOT NULL THEN jsonb_array_length(p.document->'guests') END AS list_invitations,
  (SELECT coalesce(jsonb_agg(jsonb_build_object('ceremony', s->>'ceremony', 'date', s->'date',
    'people', (SELECT coalesce(sum((g->>'people')::integer),0) FROM jsonb_array_elements(p.document->'guests') g WHERE g->'ceremonies' ? (s->>'ceremony')),
    'invitations', (SELECT count(*) FROM jsonb_array_elements(p.document->'guests') g WHERE g->'ceremonies' ? (s->>'ceremony')))), '[]'::jsonb)
    FROM jsonb_array_elements(p.document->'schedule') s) AS list_ceremony_counts,
  (jsonb_array_length(coalesce(p.document->'schedule', CASE WHEN jsonb_typeof(sr.brief->'weddingSchedule') = 'array' THEN sr.brief->'weddingSchedule' END, '[]'::jsonb)) = 0 OR EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(p.document->'schedule', CASE WHEN jsonb_typeof(sr.brief->'weddingSchedule') = 'array' THEN sr.brief->'weddingSchedule' END, '[]'::jsonb)) d WHERE coalesce(d->>'date','') = '')) AS has_unknown_dates,
  stats.people AS list_people, stats.unassigned AS list_unassigned, stats.missing_phones AS list_missing_phones,
  public.guest_planning_category(sr.brief,
    CASE WHEN p.owner_id IS NOT NULL THEN jsonb_array_length(p.document->'guests') END,
    stats.unassigned, stats.missing_phones) AS guidance_category
FROM public.service_requests sr JOIN public.acquisition_leads l ON l.id = sr.lead_id
LEFT JOIN public.guest_plans p ON p.request_id = sr.id
LEFT JOIN LATERAL (
  SELECT coalesce(sum((g->>'people')::integer),0)::integer AS people,
    count(*) FILTER (WHERE jsonb_array_length(g->'ceremonies') = 0)::integer AS unassigned,
    count(*) FILTER (WHERE btrim(g->>'phone') = '')::integer AS missing_phones
  FROM jsonb_array_elements(p.document->'guests') g
) stats ON p.owner_id IS NOT NULL;
REVOKE ALL ON public.acquisition_planning_overview FROM PUBLIC, anon;
GRANT SELECT ON public.acquisition_planning_overview TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
