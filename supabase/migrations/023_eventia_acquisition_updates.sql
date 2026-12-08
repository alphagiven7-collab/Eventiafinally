ALTER TABLE public.service_requests
  DROP CONSTRAINT IF EXISTS service_requests_price_version_check,
  DROP CONSTRAINT IF EXISTS service_requests_unit_price_cents_check;

ALTER TABLE public.service_requests
  ADD CONSTRAINT service_requests_price_version_check
    CHECK (price_version IN ('design-usd-0.40-v1', 'design-usd-0.30-v1')),
  ADD CONSTRAINT service_requests_unit_price_cents_check
    CHECK (
      (price_version = 'design-usd-0.40-v1' AND unit_price_cents = 40)
      OR (price_version = 'design-usd-0.30-v1' AND unit_price_cents = 30)
    );

ALTER TABLE public.service_requests
  ALTER COLUMN price_version SET DEFAULT 'design-usd-0.30-v1',
  ALTER COLUMN unit_price_cents SET DEFAULT 30;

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
  SELECT sr.id, sr.lead_id INTO v_existing_id, v_lead_id
  FROM public.service_requests AS sr
  WHERE sr.idempotency_key = p_idempotency_key;

  IF v_existing_id IS NOT NULL THEN
    UPDATE public.acquisition_leads
    SET full_name = btrim(p_full_name), phone = btrim(p_phone), phone_e164 = p_phone_e164
    WHERE id = v_lead_id;

    UPDATE public.service_requests
    SET mode = p_mode,
        brief = p_brief,
        price_version = 'design-usd-0.30-v1',
        unit_price_cents = 30,
        quantity_min = p_quantity_min,
        quantity_max = p_quantity_max,
        estimate_min_cents = p_quantity_min * 30,
        estimate_max_cents = p_quantity_max * 30,
        provisional = coalesce(p_provisional, false),
        utm = p_utm,
        updated_at = now()
    WHERE id = v_existing_id;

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
    'design-usd-0.30-v1', 30, p_quantity_min, p_quantity_max,
    p_quantity_min * 30, p_quantity_max * 30, coalesce(p_provisional, false), p_utm
  );

  INSERT INTO public.request_activities (request_id, activity_type)
  VALUES (v_request_id, 'submitted');

  RETURN QUERY SELECT v_request_id, 'EVT-' || upper(left(replace(v_request_id::text, '-', ''), 8));
END;
$$;

NOTIFY pgrst, 'reload schema';
