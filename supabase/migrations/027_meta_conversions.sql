-- Apply after the existing acquisition migrations. No conversion is backfilled.
BEGIN;

CREATE SCHEMA IF NOT EXISTS eventia_private;
REVOKE ALL ON SCHEMA eventia_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA eventia_private TO service_role;

CREATE TABLE IF NOT EXISTS public.meta_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  granted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '180 days'),
  revoked_at timestamptz,
  CHECK (expires_at > granted_at AND expires_at <= granted_at + interval '180 days'),
  CHECK (revoked_at IS NULL OR revoked_at >= granted_at)
);
CREATE INDEX IF NOT EXISTS meta_consents_expiry_idx ON public.meta_consents (expires_at);

CREATE TABLE IF NOT EXISTS public.meta_request_attribution (
  request_id uuid PRIMARY KEY REFERENCES public.service_requests(id) ON DELETE CASCADE,
  consent_id uuid NOT NULL REFERENCES public.meta_consents(id) ON DELETE CASCADE,
  "match" jsonb NOT NULL,
  CHECK (
    jsonb_typeof("match") = 'object'
    AND pg_column_size("match") <= 2048
    AND ("match" - ARRAY['fbp', 'fbc', 'phoneHash', 'emailHash']) = '{}'::jsonb
  )
);
CREATE INDEX IF NOT EXISTS meta_request_attribution_consent_idx ON public.meta_request_attribution (consent_id);

CREATE TABLE IF NOT EXISTS public.meta_event_outbox (
  event_id text PRIMARY KEY CHECK (event_id ~ '^[A-Za-z0-9:_-]{1,128}$'),
  event_name text NOT NULL CHECK (event_name IN ('PageView', 'ViewContent', 'Contact', 'Lead', 'Purchase', 'QualifiedLead', 'PrototypeAccepted', 'DepositPaid')),
  consent_id uuid REFERENCES public.meta_consents(id) ON DELETE SET NULL,
  request_id uuid REFERENCES public.service_requests(id) ON DELETE CASCADE,
  payload jsonb CHECK (payload IS NULL OR (jsonb_typeof(payload) = 'object' AND pg_column_size(payload) <= 8192)),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'leased', 'sent', 'rejected', 'expired', 'revoked')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_id uuid,
  lease_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '47 hours'),
  completed_at timestamptz,
  CHECK (expires_at <= created_at + interval '47 hours'),
  CHECK ((state = 'leased' AND lease_id IS NOT NULL AND lease_until IS NOT NULL)
         OR (state <> 'leased' AND lease_id IS NULL AND lease_until IS NULL)),
  CHECK ((state IN ('pending', 'leased') AND payload IS NOT NULL AND consent_id IS NOT NULL AND completed_at IS NULL)
         OR (state NOT IN ('pending', 'leased') AND payload IS NULL AND completed_at IS NOT NULL)),
  CHECK ((request_id IS NULL) = (event_name IN ('PageView', 'ViewContent', 'Contact')))
);
CREATE UNIQUE INDEX IF NOT EXISTS meta_outbox_request_event_idx
  ON public.meta_event_outbox (request_id, event_name) WHERE request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS meta_outbox_ready_idx
  ON public.meta_event_outbox (next_attempt_at, created_at) WHERE state IN ('pending', 'leased');
CREATE INDEX IF NOT EXISTS meta_outbox_active_expiry_idx
  ON public.meta_event_outbox (expires_at) WHERE state IN ('pending', 'leased') OR request_id IS NULL;
CREATE INDEX IF NOT EXISTS meta_outbox_consent_idx ON public.meta_event_outbox (consent_id, created_at DESC);

ALTER TABLE public.meta_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meta_request_attribution ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meta_event_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.meta_consents, public.meta_request_attribution, public.meta_event_outbox FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.meta_consents, public.meta_request_attribution, public.meta_event_outbox TO service_role;

CREATE OR REPLACE FUNCTION eventia_private.valid_meta_website_user(p_user jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
BEGIN
  IF jsonb_typeof(p_user) IS DISTINCT FROM 'object'
    OR NOT (p_user ? 'userAgent')
    OR (p_user - ARRAY['fbp', 'fbc', 'phoneHash', 'emailHash', 'ip', 'userAgent']) <> '{}'::jsonb
    OR EXISTS (SELECT 1 FROM jsonb_each(p_user) AS item WHERE jsonb_typeof(item.value) <> 'string')
  THEN
    RETURN false;
  END IF;

  RETURN char_length(btrim(p_user ->> 'userAgent')) BETWEEN 1 AND 1024
    AND (p_user ->> 'userAgent') !~ '[[:cntrl:]]'
    AND (NOT (p_user ? 'ip') OR (p_user ->> 'ip') ~ '^[[:xdigit:].:]{3,45}$')
    AND (NOT (p_user ? 'fbp') OR (char_length(p_user ->> 'fbp') <= 512 AND (p_user ->> 'fbp') ~ '^fb\.[0-9]+\.[0-9]+\.[A-Za-z0-9._~-]+$'))
    AND (NOT (p_user ? 'fbc') OR (char_length(p_user ->> 'fbc') <= 512 AND (p_user ->> 'fbc') ~ '^fb\.[0-9]+\.[0-9]+\.[A-Za-z0-9._~-]+$'))
    AND (NOT (p_user ? 'phoneHash') OR (p_user ->> 'phoneHash') ~ '^[a-f0-9]{64}$')
    AND (NOT (p_user ? 'emailHash') OR (p_user ->> 'emailHash') ~ '^[a-f0-9]{64}$');
END;
$$;
REVOKE ALL ON FUNCTION eventia_private.valid_meta_website_user(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION eventia_private.valid_meta_website_user(jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.revoke_meta_consent(p_consent_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
BEGIN
  IF current_user <> 'service_role' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'meta_service_role_required';
  END IF;
  UPDATE public.meta_consents
  SET revoked_at = coalesce(revoked_at, clock_timestamp())
  WHERE id = p_consent_id;
  IF NOT FOUND THEN RETURN false; END IF;

  UPDATE public.meta_event_outbox
  SET state = 'revoked', payload = NULL, lease_id = NULL, lease_until = NULL, completed_at = clock_timestamp()
  WHERE consent_id = p_consent_id AND state IN ('pending', 'leased');

  DELETE FROM public.meta_request_attribution WHERE consent_id = p_consent_id;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.enqueue_meta_web_event(p_consent_id uuid, p_payload jsonb)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_event_id text := p_payload ->> 'eventId';
  v_event_name text := p_payload ->> 'eventName';
BEGIN
  IF current_user <> 'service_role' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'meta_service_role_required';
  END IF;
  IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR pg_column_size(p_payload) > 8192
    OR (p_payload - ARRAY['eventId', 'eventName', 'eventTime', 'actionSource', 'sourceUrl', 'user', 'data']) <> '{}'::jsonb
    OR v_event_id IS NULL OR v_event_id !~ '^[A-Za-z0-9:_-]{1,128}$'
    OR v_event_name IS NULL OR v_event_name NOT IN ('PageView', 'ViewContent', 'Contact')
    OR (p_payload ->> 'actionSource') IS DISTINCT FROM 'website'
    OR NOT coalesce((p_payload ->> 'sourceUrl') ~ '^https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?/((pricing|exemples|demande|demo)/?)?$', false)
    OR char_length(p_payload ->> 'sourceUrl') > 2048
    OR NOT eventia_private.valid_meta_website_user(p_payload -> 'user')
    OR (p_payload -> 'user') ?| ARRAY['phoneHash', 'emailHash']
    OR (p_payload ? 'data' AND (
      jsonb_typeof(p_payload -> 'data') IS DISTINCT FROM 'object'
      OR ((p_payload -> 'data') - 'content_name') <> '{}'::jsonb
      OR ((p_payload -> 'data') ? 'content_name' AND jsonb_typeof(p_payload #> '{data,content_name}') IS DISTINCT FROM 'string')
      OR char_length(p_payload #>> '{data,content_name}') > 100
    ))
  THEN
    RETURN false;
  END IF;

  -- This row lock serializes the quota and a concurrent revocation for this choice.
  PERFORM 1 FROM public.meta_consents
  WHERE id = p_consent_id AND revoked_at IS NULL AND expires_at > v_now
  FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  IF EXISTS (SELECT 1 FROM public.meta_event_outbox WHERE event_id = v_event_id) THEN
    RETURN EXISTS (
      SELECT 1 FROM public.meta_event_outbox
      WHERE event_id = v_event_id AND consent_id = p_consent_id AND event_name = v_event_name AND expires_at > v_now
    );
  END IF;
  IF (SELECT count(*) FROM public.meta_event_outbox
      WHERE consent_id = p_consent_id AND request_id IS NULL AND created_at > v_now - interval '1 hour') >= 60
  THEN
    RETURN false;
  END IF;

  INSERT INTO public.meta_event_outbox (event_id, event_name, consent_id, payload, created_at, expires_at)
  VALUES (v_event_id, v_event_name, p_consent_id,
    jsonb_set(p_payload, '{eventTime}', to_jsonb(floor(extract(epoch FROM v_now))::bigint)),
    v_now, v_now + interval '47 hours')
  ON CONFLICT DO NOTHING;
  RETURN FOUND;
END;
$$;

-- Keep the existing submission RPC and its validation, pricing and locking as the source of truth.
GRANT EXECUTE ON FUNCTION public.submit_acquisition_request(uuid, text, text, text, boolean, text, jsonb, integer, integer, boolean, jsonb, text) TO service_role;
GRANT SELECT (id, idempotency_key, submitted_at) ON public.service_requests TO service_role;

CREATE OR REPLACE FUNCTION public.submit_acquisition_request_with_meta(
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
  p_website text,
  p_consent_id uuid,
  p_meta jsonb
)
RETURNS TABLE (request_id uuid, request_reference text, meta_event_id text)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
  v_existing boolean;
  v_submission record;
  v_submitted_at timestamptz;
  v_event_id text;
  v_user jsonb := p_meta -> 'user';
BEGIN
  IF current_user <> 'service_role' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'meta_service_role_required';
  END IF;
  -- Same lock as the original RPC, including when it is called directly.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text, 0));
  SELECT EXISTS (SELECT 1 FROM public.service_requests WHERE idempotency_key = p_idempotency_key)
  INTO v_existing;

  SELECT submitted.request_id, submitted.request_reference INTO STRICT v_submission
  FROM public.submit_acquisition_request(
    p_idempotency_key, p_full_name, p_phone, p_phone_e164, p_consent, p_mode, p_brief,
    p_quantity_min, p_quantity_max, p_provisional, p_utm, p_website
  ) AS submitted;

  BEGIN
    PERFORM 1 FROM public.meta_consents
    WHERE id = p_consent_id AND revoked_at IS NULL AND expires_at > clock_timestamp()
    FOR SHARE;

    IF FOUND THEN
      IF v_existing THEN
        SELECT e.event_id INTO v_event_id
        FROM public.meta_event_outbox AS e
        WHERE e.request_id = v_submission.request_id AND e.event_name = 'Lead'
          AND e.consent_id = p_consent_id AND e.state NOT IN ('expired', 'revoked')
          AND e.expires_at > clock_timestamp();
      ELSIF jsonb_typeof(p_meta) = 'object'
        AND pg_column_size(p_meta) <= 4096
        AND (p_meta - ARRAY['sourceUrl', 'user']) = '{}'::jsonb
        AND (p_meta ->> 'sourceUrl') ~ '^https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?/demande/?$'
        AND eventia_private.valid_meta_website_user(v_user)
      THEN
        SELECT submitted_at INTO STRICT v_submitted_at FROM public.service_requests WHERE id = v_submission.request_id;
        INSERT INTO public.meta_request_attribution (request_id, consent_id, "match")
        VALUES (v_submission.request_id, p_consent_id, v_user - ARRAY['ip', 'userAgent']);

        v_event_id := 'Lead:' || v_submission.request_id::text;
        INSERT INTO public.meta_event_outbox (event_id, event_name, consent_id, request_id, payload, expires_at)
        VALUES (v_event_id, 'Lead', p_consent_id, v_submission.request_id,
          jsonb_build_object(
            'eventName', 'Lead', 'eventId', v_event_id,
            'eventTime', floor(extract(epoch FROM v_submitted_at))::bigint,
            'actionSource', 'website', 'sourceUrl', p_meta ->> 'sourceUrl',
            'user', v_user
          ), v_submitted_at + interval '47 hours');
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- Analytics must not undo the existing request. Never expose payloads or exception details.
    v_event_id := NULL;
  END;

  RETURN QUERY SELECT v_submission.request_id, v_submission.request_reference, v_event_id;
END;
$$;

ALTER TABLE public.service_requests
  ADD COLUMN IF NOT EXISTS payment_received_cents integer,
  ADD COLUMN IF NOT EXISTS payment_currency text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_requests_payment_recorded_check' AND conrelid = 'public.service_requests'::regclass) THEN
    ALTER TABLE public.service_requests
      ADD CONSTRAINT service_requests_payment_recorded_check CHECK (
        (payment_received_cents IS NULL AND payment_currency IS NULL)
        OR (payment_received_cents IS NOT NULL AND payment_received_cents > 0
            AND payment_currency IS NOT NULL AND payment_currency ~ '^[A-Z]{3}$')
      );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_acquisition_request(
  p_request_id uuid,
  p_changes jsonb,
  p_note text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
  v_payment_status text;
  v_next_payment_status text;
  v_amount integer;
  v_currency text;
  v_has_payment_data boolean;
BEGIN
  IF p_request_id IS NULL
    OR jsonb_typeof(p_changes) IS DISTINCT FROM 'object'
    OR (p_changes - ARRAY['commercial_status', 'production_status', 'payment_status', 'assigned_to', 'follow_up_at',
                         'payment_received_cents', 'payment_currency']) <> '{}'::jsonb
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
    OR (p_changes ? 'payment_received_cents') <> (p_changes ? 'payment_currency')
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_update';
  END IF;

  SELECT sr.payment_status, sr.payment_received_cents, sr.payment_currency
  INTO v_payment_status, v_amount, v_currency
  FROM public.service_requests AS sr WHERE sr.id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  v_next_payment_status := coalesce(p_changes ->> 'payment_status', v_payment_status);
  v_has_payment_data := p_changes ? 'payment_received_cents';
  IF v_has_payment_data THEN
    IF p_changes -> 'payment_received_cents' = 'null'::jsonb AND p_changes -> 'payment_currency' = 'null'::jsonb THEN
      v_amount := NULL;
      v_currency := NULL;
    ELSIF v_next_payment_status = 'paid'
      AND jsonb_typeof(p_changes -> 'payment_received_cents') = 'number'
      AND (p_changes ->> 'payment_received_cents') ~ '^[1-9][0-9]{0,9}$'
      AND (p_changes ->> 'payment_received_cents')::numeric <= 2147483647
      AND jsonb_typeof(p_changes -> 'payment_currency') = 'string'
      AND (p_changes ->> 'payment_currency') ~ '^[A-Z]{3}$'
    THEN
      v_amount := (p_changes ->> 'payment_received_cents')::integer;
      v_currency := p_changes ->> 'payment_currency';
    ELSE
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_payment_record';
    END IF;
  ELSIF v_next_payment_status <> 'paid' OR v_payment_status <> 'paid' THEN
    v_amount := NULL;
    v_currency := NULL;
  END IF;

  IF p_changes <> '{}'::jsonb THEN
    UPDATE public.service_requests
    SET commercial_status = CASE WHEN p_changes ? 'commercial_status' THEN p_changes ->> 'commercial_status' ELSE commercial_status END,
        production_status = CASE WHEN p_changes ? 'production_status' THEN p_changes ->> 'production_status' ELSE production_status END,
        payment_status = v_next_payment_status,
        payment_received_cents = v_amount,
        payment_currency = v_currency,
        assigned_to = CASE WHEN p_changes ? 'assigned_to' THEN nullif(p_changes ->> 'assigned_to', '')::uuid ELSE assigned_to END,
        follow_up_at = CASE WHEN p_changes ? 'follow_up_at' THEN nullif(p_changes ->> 'follow_up_at', '')::timestamptz ELSE follow_up_at END,
        updated_at = now()
    WHERE id = p_request_id;

    INSERT INTO public.request_activities (request_id, actor_id, activity_type, details)
    VALUES (p_request_id, auth.uid(), 'status_changed', p_changes);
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

CREATE OR REPLACE FUNCTION eventia_private.queue_meta_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_event_name text;
  v_event_id text;
  v_consent_id uuid;
  v_match jsonb;
  v_data jsonb;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF NEW.payment_status = 'deposit_received' AND OLD.payment_status = 'not_received' THEN
    v_event_name := 'DepositPaid';
  ELSIF NEW.payment_status = 'paid' AND OLD.payment_status <> 'paid'
    AND NEW.payment_received_cents > 0 AND NEW.payment_currency IS NOT NULL
  THEN
    v_event_name := 'Purchase';
    v_data := jsonb_build_object('value', NEW.payment_received_cents / 100.0, 'currency', NEW.payment_currency);
  ELSE
    RETURN NEW;
  END IF;

  SELECT c.id, a."match" INTO v_consent_id, v_match
  FROM public.meta_request_attribution AS a
  JOIN public.meta_consents AS c ON c.id = a.consent_id
  WHERE a.request_id = NEW.id AND c.revoked_at IS NULL AND c.expires_at > v_now
  FOR SHARE OF c;
  IF NOT FOUND OR v_match = '{}'::jsonb THEN RETURN NEW; END IF;

  v_event_id := v_event_name || ':' || NEW.id::text;
  INSERT INTO public.meta_event_outbox (event_id, event_name, consent_id, request_id, payload, created_at, expires_at)
  VALUES (
    v_event_id, v_event_name, v_consent_id, NEW.id,
    jsonb_strip_nulls(jsonb_build_object(
      'eventName', v_event_name, 'eventId', v_event_id, 'eventTime', floor(extract(epoch FROM v_now))::bigint,
      'actionSource', 'other', 'user', v_match, 'data', v_data
    )),
    v_now, v_now + interval '47 hours'
  )
  ON CONFLICT DO NOTHING;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- A conversion must never prevent the authenticated payment update.
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION eventia_private.queue_meta_payment() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS service_requests_meta_payment ON public.service_requests;
CREATE TRIGGER service_requests_meta_payment
  AFTER UPDATE OF payment_status ON public.service_requests
  FOR EACH ROW WHEN (OLD.payment_status IS DISTINCT FROM NEW.payment_status)
  EXECUTE FUNCTION eventia_private.queue_meta_payment();

CREATE OR REPLACE FUNCTION public.claim_meta_events(p_limit integer DEFAULT 10, p_event_ids text[] DEFAULT NULL)
RETURNS TABLE (event_id text, payload jsonb, lease_id uuid, attempts integer)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
BEGIN
  IF current_user <> 'service_role' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'meta_service_role_required';
  END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 25
    OR (p_event_ids IS NOT NULL AND cardinality(p_event_ids) > 100)
  THEN
    RETURN;
  END IF;

  -- Row locks on the claim below prevent two workers from leasing the same action.
  -- Terminal rows for requests remain as deduplication markers, with no payload.
  UPDATE public.meta_event_outbox AS e
  SET state = 'expired', payload = NULL, lease_id = NULL, lease_until = NULL, completed_at = v_now
  WHERE e.state IN ('pending', 'leased') AND (
    e.expires_at <= v_now OR NOT EXISTS (
      SELECT 1 FROM public.meta_consents AS c
      WHERE c.id = e.consent_id AND c.revoked_at IS NULL AND c.expires_at > v_now
    )
  );
  DELETE FROM public.meta_event_outbox AS e WHERE e.request_id IS NULL AND e.expires_at <= v_now;
  DELETE FROM public.meta_consents AS c WHERE c.expires_at <= v_now;

  RETURN QUERY
  WITH ready AS (
    SELECT e.event_id
    FROM public.meta_event_outbox AS e
    JOIN public.meta_consents AS c ON c.id = e.consent_id
    WHERE c.revoked_at IS NULL AND c.expires_at > v_now AND e.expires_at > v_now
      AND ((e.state = 'pending' AND e.next_attempt_at <= v_now) OR (e.state = 'leased' AND e.lease_until <= v_now))
      AND (p_event_ids IS NULL OR e.event_id = ANY(p_event_ids))
    ORDER BY e.next_attempt_at, e.created_at, e.event_id
    LIMIT p_limit
    FOR UPDATE OF e SKIP LOCKED
  )
  UPDATE public.meta_event_outbox AS e
  SET state = 'leased', lease_id = gen_random_uuid(), lease_until = v_now + interval '90 seconds', attempts = e.attempts + 1
  FROM ready
  WHERE e.event_id = ready.event_id
  RETURNING e.event_id, e.payload, e.lease_id, e.attempts;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_meta_event(p_event_id text, p_lease_id uuid, p_outcome text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
BEGIN
  IF current_user <> 'service_role' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'meta_service_role_required';
  END IF;
  IF p_outcome IS NULL OR p_outcome NOT IN ('sent', 'retry', 'rejected') THEN RETURN false; END IF;
  UPDATE public.meta_event_outbox AS e
  SET state = CASE WHEN p_outcome = 'retry' THEN 'pending' ELSE p_outcome END,
      payload = CASE WHEN p_outcome = 'retry' THEN e.payload ELSE NULL END,
      completed_at = CASE WHEN p_outcome = 'retry' THEN NULL ELSE v_now END,
      lease_id = NULL,
      lease_until = NULL,
      next_attempt_at = CASE WHEN p_outcome = 'retry' THEN
        v_now + interval '1 minute' * least(360, power(2, least(e.attempts - 1, 10)))
        ELSE e.next_attempt_at END
  WHERE e.event_id = p_event_id AND e.lease_id = p_lease_id AND e.state = 'leased' AND e.lease_until > v_now;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.revoke_meta_consent(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enqueue_meta_web_event(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.submit_acquisition_request_with_meta(uuid, text, text, text, boolean, text, jsonb, integer, integer, boolean, jsonb, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_meta_events(integer, text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_meta_event(text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_meta_consent(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.enqueue_meta_web_event(uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.submit_acquisition_request_with_meta(uuid, text, text, text, boolean, text, jsonb, integer, integer, boolean, jsonb, text, uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_meta_events(integer, text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_meta_event(text, uuid, text) TO service_role;
NOTIFY pgrst, 'reload schema';

COMMIT;
