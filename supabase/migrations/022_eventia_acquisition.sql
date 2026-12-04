CREATE TABLE IF NOT EXISTS public.acquisition_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL CHECK (char_length(full_name) BETWEEN 1 AND 100),
  phone text NOT NULL CHECK (char_length(phone) BETWEEN 8 AND 30),
  phone_e164 text NOT NULL CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  consent_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS acquisition_leads_phone_created_idx
  ON public.acquisition_leads (phone_e164, created_at DESC);

CREATE TABLE IF NOT EXISTS public.service_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL REFERENCES public.acquisition_leads(id) ON DELETE CASCADE,
  idempotency_key uuid NOT NULL UNIQUE,
  mode text NOT NULL CHECK (mode IN ('quick', 'full')),
  schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version = 1),
  brief jsonb NOT NULL CHECK (jsonb_typeof(brief) = 'object' AND pg_column_size(brief) <= 16384),
  price_version text NOT NULL CHECK (price_version = 'design-usd-0.40-v1'),
  unit_price_cents integer NOT NULL DEFAULT 40 CHECK (unit_price_cents = 40),
  quantity_min integer CHECK (quantity_min BETWEEN 1 AND 10000),
  quantity_max integer CHECK (quantity_max BETWEEN 1 AND 10000),
  estimate_min_cents integer CHECK (estimate_min_cents = quantity_min * unit_price_cents),
  estimate_max_cents integer CHECK (estimate_max_cents = quantity_max * unit_price_cents),
  provisional boolean NOT NULL DEFAULT false,
  source text NOT NULL DEFAULT 'demande' CHECK (source = 'demande'),
  utm jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(utm) = 'object' AND pg_column_size(utm) <= 1024),
  commercial_status text NOT NULL DEFAULT 'new'
    CHECK (commercial_status IN ('new', 'contacted', 'discussion', 'accepted', 'lost')),
  production_status text NOT NULL DEFAULT 'not_started'
    CHECK (production_status IN ('not_started', 'draft_presented', 'in_design', 'finalized')),
  payment_status text NOT NULL DEFAULT 'not_received'
    CHECK (payment_status IN ('not_received', 'deposit_received', 'paid')),
  assigned_to uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  follow_up_at timestamptz,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (quantity_min IS NULL AND quantity_max IS NULL
      AND estimate_min_cents IS NULL AND estimate_max_cents IS NULL)
    OR
    (quantity_min IS NOT NULL AND quantity_max IS NOT NULL
      AND quantity_max >= quantity_min
      AND estimate_min_cents IS NOT NULL AND estimate_max_cents IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS service_requests_status_submitted_idx
  ON public.service_requests (commercial_status, submitted_at DESC);
CREATE INDEX IF NOT EXISTS service_requests_lead_idx
  ON public.service_requests (lead_id);

CREATE TABLE IF NOT EXISTS public.request_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.service_requests(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  activity_type text NOT NULL CHECK (activity_type IN ('submitted', 'note', 'status_changed')),
  message text CHECK (message IS NULL OR char_length(message) <= 2000),
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS request_activities_request_created_idx
  ON public.request_activities (request_id, created_at);

ALTER TABLE public.acquisition_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.request_activities ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.acquisition_leads, public.service_requests, public.request_activities FROM anon, authenticated;
GRANT SELECT, UPDATE ON public.acquisition_leads, public.service_requests TO authenticated;
GRANT SELECT, INSERT ON public.request_activities TO authenticated;

DROP POLICY IF EXISTS "Admins read acquisition leads" ON public.acquisition_leads;
CREATE POLICY "Admins read acquisition leads" ON public.acquisition_leads
  FOR SELECT USING (public.is_super_admin());

DROP POLICY IF EXISTS "Admins update acquisition leads" ON public.acquisition_leads;
CREATE POLICY "Admins update acquisition leads" ON public.acquisition_leads
  FOR UPDATE USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "Admins manage service requests" ON public.service_requests;
CREATE POLICY "Admins manage service requests" ON public.service_requests
  FOR ALL USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "Admins read request activities" ON public.request_activities;
CREATE POLICY "Admins read request activities" ON public.request_activities
  FOR SELECT USING (public.is_super_admin());

DROP POLICY IF EXISTS "Admins insert request activities" ON public.request_activities;
CREATE POLICY "Admins insert request activities" ON public.request_activities
  FOR INSERT WITH CHECK (public.is_super_admin());

CREATE OR REPLACE FUNCTION public.submit_acquisition_request(
  p_idempotency_key uuid,
  p_full_name text,
  p_phone text,
  p_phone_e164 text,
  p_consent boolean,
  p_mode text,
  p_brief jsonb,
  p_quantity_min integer,
  p_quantity_max integer,
  p_provisional boolean,
  p_utm jsonb,
  p_website text DEFAULT ''
)
RETURNS TABLE (request_id uuid, request_reference text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
SET row_security = off
AS $$
DECLARE
  v_existing_id uuid;
  v_lead_id uuid;
  v_request_id uuid;
  v_total integer;
  v_quantity_mode text;
  v_expected_quantity integer;
  v_people integer;
  v_couples integer;
BEGIN
  IF p_idempotency_key IS NULL
    OR p_consent IS DISTINCT FROM true
    OR p_mode IS NULL
    OR p_mode NOT IN ('quick', 'full')
    OR p_full_name IS NULL
    OR char_length(btrim(p_full_name)) NOT BETWEEN 1 AND 100
    OR p_phone IS NULL
    OR char_length(btrim(p_phone)) NOT BETWEEN 8 AND 30
    OR p_phone_e164 IS NULL
    OR p_phone_e164 !~ '^\+[1-9][0-9]{7,14}$'
    OR p_website IS DISTINCT FROM ''
    OR jsonb_typeof(p_brief) IS DISTINCT FROM 'object'
    OR pg_column_size(p_brief) > 16384
    OR jsonb_typeof(p_utm) IS DISTINCT FROM 'object'
    OR pg_column_size(p_utm) > 1024
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_submission';
  END IF;

  IF p_quantity_min IS NOT NULL AND (p_quantity_min < 1 OR p_quantity_min > 10000) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_quantity';
  END IF;
  IF p_quantity_max IS NOT NULL AND (p_quantity_max < 1 OR p_quantity_max > 10000) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_quantity';
  END IF;
  IF (p_quantity_min IS NULL) <> (p_quantity_max IS NULL)
    OR (p_quantity_min IS NOT NULL AND p_quantity_max < p_quantity_min)
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_quantity_range';
  END IF;

  v_quantity_mode := p_brief ->> 'quantityMode';
  IF jsonb_typeof(p_brief -> 'skippedSteps') = 'array'
    AND (p_brief -> 'skippedSteps') ? 'quantity'
  THEN
    v_quantity_mode := NULL;
  END IF;

  IF v_quantity_mode = 'exact' THEN
    v_expected_quantity := nullif(p_brief ->> 'quantity', '')::integer;
    IF v_expected_quantity IS NULL
      OR p_quantity_min IS DISTINCT FROM v_expected_quantity
      OR p_quantity_max IS DISTINCT FROM v_expected_quantity
    THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_exact_quantity';
    END IF;
  ELSIF v_quantity_mode = 'range' THEN
    v_expected_quantity := nullif(p_brief ->> 'quantityMin', '')::integer;
    IF v_expected_quantity IS NULL
      OR p_quantity_min IS DISTINCT FROM v_expected_quantity
      OR p_quantity_max IS DISTINCT FROM nullif(p_brief ->> 'quantityMax', '')::integer
    THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_quantity_range';
    END IF;
  ELSIF v_quantity_mode = 'people' THEN
    v_people := nullif(p_brief ->> 'people', '')::integer;
    IF v_people IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_people_count';
    END IF;
    IF coalesce((p_brief ->> 'couplesUnknown')::boolean, false) THEN
      v_expected_quantity := v_people;
    ELSE
      v_couples := nullif(p_brief ->> 'couples', '')::integer;
      IF v_couples IS NULL OR v_couples < 0 OR v_couples > floor(v_people / 2.0) THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_couples_count';
      END IF;
      v_expected_quantity := v_people - v_couples;
    END IF;
    IF p_quantity_min IS DISTINCT FROM v_expected_quantity
      OR p_quantity_max IS DISTINCT FROM v_expected_quantity
    THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_people_estimate';
    END IF;
  ELSIF v_quantity_mode = 'unknown' OR v_quantity_mode IS NULL THEN
    IF p_quantity_min IS NOT NULL OR p_quantity_max IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'unexpected_quantity';
    END IF;
    IF v_quantity_mode = 'unknown'
      AND (
        (p_brief ->> 'quantity') IS NOT NULL
        OR (p_brief ->> 'people') IS NOT NULL
        OR (p_brief ->> 'quantityMin') IS NOT NULL
        OR (p_brief ->> 'quantityMax') IS NOT NULL
      )
    THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'unexpected_quantity';
    END IF;
  ELSE
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_quantity_mode';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text, 0));
  SELECT sr.id INTO v_existing_id
  FROM public.service_requests AS sr
  WHERE sr.idempotency_key = p_idempotency_key;

  IF v_existing_id IS NOT NULL THEN
    RETURN QUERY SELECT v_existing_id, 'EVT-' || upper(left(replace(v_existing_id::text, '-', ''), 8));
    RETURN;
  END IF;

  SELECT count(*) INTO v_total
  FROM public.acquisition_leads AS lead
  WHERE lead.phone_e164 = p_phone_e164
    AND lead.created_at > now() - interval '1 hour';
  IF v_total >= 5 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'rate_limited';
  END IF;

  INSERT INTO public.acquisition_leads (full_name, phone, phone_e164, consent_at)
  VALUES (btrim(p_full_name), btrim(p_phone), p_phone_e164, now())
  RETURNING id INTO v_lead_id;

  v_request_id := gen_random_uuid();
  INSERT INTO public.service_requests (
    id, lead_id, idempotency_key, mode, brief, price_version, unit_price_cents,
    quantity_min, quantity_max, estimate_min_cents, estimate_max_cents,
    provisional, utm
  ) VALUES (
    v_request_id, v_lead_id, p_idempotency_key, p_mode, p_brief,
    'design-usd-0.40-v1', 40, p_quantity_min, p_quantity_max,
    p_quantity_min * 40, p_quantity_max * 40, coalesce(p_provisional, false), p_utm
  );

  INSERT INTO public.request_activities (request_id, activity_type)
  VALUES (v_request_id, 'submitted');

  RETURN QUERY SELECT v_request_id, 'EVT-' || upper(left(replace(v_request_id::text, '-', ''), 8));
END;
$$;

REVOKE ALL ON FUNCTION public.submit_acquisition_request(uuid, text, text, text, boolean, text, jsonb, integer, integer, boolean, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_acquisition_request(uuid, text, text, text, boolean, text, jsonb, integer, integer, boolean, jsonb, text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.update_acquisition_request(
  p_request_id uuid,
  p_changes jsonb,
  p_note text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF p_request_id IS NULL
    OR jsonb_typeof(p_changes) IS DISTINCT FROM 'object'
    OR (p_changes - ARRAY['commercial_status', 'production_status', 'payment_status', 'assigned_to', 'follow_up_at']) <> '{}'::jsonb
    OR (p_note IS NOT NULL AND char_length(btrim(p_note)) > 2000)
    OR (p_changes ? 'commercial_status' AND (
      p_changes ->> 'commercial_status' IS NULL
      OR p_changes ->> 'commercial_status' NOT IN ('new', 'contacted', 'discussion', 'accepted', 'lost')
    ))
    OR (p_changes ? 'production_status' AND (
      p_changes ->> 'production_status' IS NULL
      OR p_changes ->> 'production_status' NOT IN ('not_started', 'draft_presented', 'in_design', 'finalized')
    ))
    OR (p_changes ? 'payment_status' AND (
      p_changes ->> 'payment_status' IS NULL
      OR p_changes ->> 'payment_status' NOT IN ('not_received', 'deposit_received', 'paid')
    ))
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_update';
  END IF;

  PERFORM 1 FROM public.service_requests WHERE id = p_request_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF p_changes <> '{}'::jsonb THEN
    UPDATE public.service_requests
    SET commercial_status = CASE WHEN p_changes ? 'commercial_status' THEN p_changes ->> 'commercial_status' ELSE commercial_status END,
        production_status = CASE WHEN p_changes ? 'production_status' THEN p_changes ->> 'production_status' ELSE production_status END,
        payment_status = CASE WHEN p_changes ? 'payment_status' THEN p_changes ->> 'payment_status' ELSE payment_status END,
        assigned_to = CASE WHEN p_changes ? 'assigned_to' THEN nullif(p_changes ->> 'assigned_to', '')::uuid ELSE assigned_to END,
        follow_up_at = CASE WHEN p_changes ? 'follow_up_at' THEN nullif(p_changes ->> 'follow_up_at', '')::timestamptz ELSE follow_up_at END,
        updated_at = now()
    WHERE id = p_request_id;

    INSERT INTO public.request_activities (request_id, actor_id, activity_type, details)
    SELECT p_request_id, auth.uid(), 'status_changed', p_changes;
  END IF;

  IF nullif(btrim(p_note), '') IS NOT NULL THEN
    INSERT INTO public.request_activities (request_id, actor_id, activity_type, message)
    VALUES (p_request_id, auth.uid(), 'note', btrim(p_note));
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.update_acquisition_request(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_acquisition_request(uuid, jsonb, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
