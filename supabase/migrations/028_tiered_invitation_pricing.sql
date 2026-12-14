ALTER TABLE public.service_requests
  DROP CONSTRAINT IF EXISTS service_requests_price_version_check,
  DROP CONSTRAINT IF EXISTS service_requests_unit_price_cents_check,
  DROP CONSTRAINT IF EXISTS service_requests_estimate_min_cents_check,
  DROP CONSTRAINT IF EXISTS service_requests_estimate_max_cents_check;

DO $$
DECLARE
  v_constraint record;
BEGIN
  FOR v_constraint IN
    SELECT conname, pg_catalog.pg_get_constraintdef(oid) AS definition
    FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.service_requests'::regclass
      AND contype = 'c'
  LOOP
    IF (
      v_constraint.definition LIKE '%estimate_min_cents%'
      AND v_constraint.definition LIKE '%unit_price_cents%'
      AND v_constraint.definition NOT LIKE '%price_version%'
    ) OR (
      v_constraint.definition LIKE '%estimate_max_cents%'
      AND v_constraint.definition LIKE '%unit_price_cents%'
      AND v_constraint.definition NOT LIKE '%price_version%'
    ) THEN
      EXECUTE format(
        'ALTER TABLE public.service_requests DROP CONSTRAINT %I',
        v_constraint.conname
      );
    END IF;
  END LOOP;
END;
$$;

ALTER TABLE public.service_requests
  ADD CONSTRAINT service_requests_price_version_check
    CHECK (price_version IN (
      'design-usd-0.40-v1',
      'design-usd-0.30-v1',
      'design-usd-0.40-tier-150-v1'
    )),
  ADD CONSTRAINT service_requests_unit_price_cents_check
    CHECK (
      (price_version IN ('design-usd-0.40-v1', 'design-usd-0.40-tier-150-v1') AND unit_price_cents = 40)
      OR (price_version = 'design-usd-0.30-v1' AND unit_price_cents = 30)
    ),
  ADD CONSTRAINT service_requests_estimate_min_cents_check
    CHECK (
      estimate_min_cents IS NULL
      OR estimate_min_cents = CASE price_version
        WHEN 'design-usd-0.40-v1' THEN quantity_min * 40
        WHEN 'design-usd-0.30-v1' THEN quantity_min * 30
        WHEN 'design-usd-0.40-tier-150-v1'
          THEN least(quantity_min, 150) * 40 + greatest(quantity_min - 150, 0) * 30
      END
    ),
  ADD CONSTRAINT service_requests_estimate_max_cents_check
    CHECK (
      estimate_max_cents IS NULL
      OR estimate_max_cents = CASE price_version
        WHEN 'design-usd-0.40-v1' THEN quantity_max * 40
        WHEN 'design-usd-0.30-v1' THEN quantity_max * 30
        WHEN 'design-usd-0.40-tier-150-v1'
          THEN least(quantity_max, 150) * 40 + greatest(quantity_max - 150, 0) * 30
      END
    );

ALTER TABLE public.service_requests
  ALTER COLUMN price_version SET DEFAULT 'design-usd-0.40-tier-150-v1',
  ALTER COLUMN unit_price_cents SET DEFAULT 40;

CREATE OR REPLACE FUNCTION public.preserve_service_request_pricing()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  v_price_version text;
  v_unit_price_cents integer;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_price_version := OLD.price_version;
    v_unit_price_cents := OLD.unit_price_cents;
  ELSE
    v_price_version := 'design-usd-0.40-tier-150-v1';
    v_unit_price_cents := 40;
  END IF;

  NEW.price_version := v_price_version;
  NEW.unit_price_cents := v_unit_price_cents;

  IF NEW.quantity_min IS NULL THEN
    NEW.estimate_min_cents := NULL;
    NEW.estimate_max_cents := NULL;
  ELSE
    CASE v_price_version
      WHEN 'design-usd-0.40-v1' THEN
        NEW.estimate_min_cents := NEW.quantity_min * 40;
        NEW.estimate_max_cents := NEW.quantity_max * 40;
      WHEN 'design-usd-0.30-v1' THEN
        NEW.estimate_min_cents := NEW.quantity_min * 30;
        NEW.estimate_max_cents := NEW.quantity_max * 30;
      WHEN 'design-usd-0.40-tier-150-v1' THEN
        NEW.estimate_min_cents := least(NEW.quantity_min, 150) * 40
          + greatest(NEW.quantity_min - 150, 0) * 30;
        NEW.estimate_max_cents := least(NEW.quantity_max, 150) * 40
          + greatest(NEW.quantity_max - 150, 0) * 30;
    END CASE;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS preserve_service_request_pricing ON public.service_requests;
CREATE TRIGGER preserve_service_request_pricing
  BEFORE INSERT OR UPDATE ON public.service_requests
  FOR EACH ROW EXECUTE FUNCTION public.preserve_service_request_pricing();

NOTIFY pgrst, 'reload schema';
