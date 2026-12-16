-- Additive: optional private seating and admin-controlled order/import. No existing guests are changed.
BEGIN;
CREATE OR REPLACE FUNCTION public.valid_guest_plan_core(p jsonb) RETURNS boolean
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

CREATE OR REPLACE FUNCTION public.guest_plan_table_key(p_name text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=public AS $$
  SELECT lower(regexp_replace(btrim(regexp_replace(btrim(p_name),'^(table\s+)+','','i')),'\s+',' ','g'))
$$;
CREATE OR REPLACE FUNCTION public.valid_guest_plan(p jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE s jsonb; t jsonb; a jsonb;
BEGIN
  IF pg_column_size(p)>1048576 OR NOT public.valid_guest_plan_core(p - 'seating') THEN RETURN false; END IF;
  IF NOT (p ? 'seating') THEN RETURN true; END IF;
  IF jsonb_typeof(p->'seating') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'seating') > 3 THEN RETURN false; END IF;
  IF (SELECT count(DISTINCT x->>'ceremony') FROM jsonb_array_elements(p->'seating') x) <> jsonb_array_length(p->'seating') THEN RETURN false; END IF;
  FOR s IN SELECT * FROM jsonb_array_elements(p->'seating') LOOP
    IF jsonb_typeof(s) <> 'object' OR (s-ARRAY['ceremony','enabled','tables','assignments']) <> '{}'::jsonb
      OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p->'schedule') x WHERE x->'ceremony'=s->'ceremony')
      OR jsonb_typeof(s->'enabled') IS DISTINCT FROM 'boolean'
      OR jsonb_typeof(s->'tables') IS DISTINCT FROM 'array' OR jsonb_array_length(s->'tables')>200
      OR jsonb_typeof(s->'assignments') IS DISTINCT FROM 'array' OR jsonb_array_length(s->'assignments')>1000 THEN RETURN false; END IF;
    IF (SELECT count(DISTINCT x->>'id') FROM jsonb_array_elements(s->'tables') x) <> jsonb_array_length(s->'tables')
      OR (SELECT count(DISTINCT public.guest_plan_table_key(x->>'name')) FROM jsonb_array_elements(s->'tables') x) <> jsonb_array_length(s->'tables')
      OR (SELECT count(DISTINCT x->>'guestId') FROM jsonb_array_elements(s->'assignments') x) <> jsonb_array_length(s->'assignments') THEN RETURN false; END IF;
    FOR t IN SELECT * FROM jsonb_array_elements(s->'tables') LOOP
      IF jsonb_typeof(t)<>'object' OR (t-ARRAY['id','name','capacity']) <> '{}'::jsonb
        OR t->>'id' IS NULL OR t->>'id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        OR jsonb_typeof(t->'name') IS DISTINCT FROM 'string' OR char_length(btrim(t->>'name')) NOT BETWEEN 1 AND 60
        OR NOT (t ? 'capacity') THEN RETURN false; END IF;
      IF t->'capacity' <> 'null'::jsonb AND (jsonb_typeof(t->'capacity') <> 'number' OR t->>'capacity' !~ '^\d+$' OR (t->>'capacity')::integer NOT BETWEEN 1 AND 1000) THEN RETURN false; END IF;
    END LOOP;
    FOR a IN SELECT * FROM jsonb_array_elements(s->'assignments') LOOP
      IF jsonb_typeof(a)<>'object' OR (a-ARRAY['guestId','tableId'])<>'{}'::jsonb
        OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(s->'tables') x WHERE x->'id'=a->'tableId')
        OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p->'guests') g WHERE g->'id'=a->'guestId' AND g->'ceremonies' ? (s->>'ceremony')) THEN RETURN false; END IF;
    END LOOP;
  END LOOP;
  RETURN true;
EXCEPTION WHEN OTHERS THEN RETURN false;
END $$;

ALTER TABLE public.guest_plans ADD COLUMN IF NOT EXISTS order_created_at timestamptz;
CREATE TABLE IF NOT EXISTS public.guest_plan_followups (
  owner_id uuid PRIMARY KEY REFERENCES public.guest_plans(owner_id) ON DELETE CASCADE,
  assigned_to uuid REFERENCES auth.users(id), follow_up_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.guest_plan_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES public.guest_plans(owner_id) ON DELETE CASCADE,
  actor_id uuid REFERENCES auth.users(id), kind text NOT NULL CHECK(kind IN ('followup','order','import')),
  note text CHECK(char_length(note)<=2000), details jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.guest_plan_imports (
  owner_id uuid NOT NULL REFERENCES public.guest_plans(owner_id) ON DELETE CASCADE,
  ceremony text NOT NULL CHECK(ceremony IN ('customary','civil','religious')),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(owner_id,ceremony), UNIQUE(event_id)
);
CREATE TABLE IF NOT EXISTS public.guest_plan_import_guests (
  owner_id uuid NOT NULL, ceremony text NOT NULL, source_id uuid NOT NULL,
  target_id uuid, -- Intentionally retained after guest deletion: re-import must not silently recreate it.
  PRIMARY KEY(owner_id,ceremony,source_id),
  FOREIGN KEY(owner_id,ceremony) REFERENCES public.guest_plan_imports(owner_id,ceremony) ON DELETE CASCADE
);
ALTER TABLE public.guest_plan_followups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_plan_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_plan_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_plan_import_guests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.guest_plan_followups,public.guest_plan_activities,public.guest_plan_imports,public.guest_plan_import_guests FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.guest_plan_followups,public.guest_plan_activities,public.guest_plan_imports,public.guest_plan_import_guests TO authenticated;
DROP POLICY IF EXISTS "Admin planning followup" ON public.guest_plan_followups;
CREATE POLICY "Admin planning followup" ON public.guest_plan_followups FOR SELECT TO authenticated USING(public.is_super_admin());
DROP POLICY IF EXISTS "Admin planning history" ON public.guest_plan_activities;
CREATE POLICY "Admin planning history" ON public.guest_plan_activities FOR SELECT TO authenticated USING(public.is_super_admin());
DROP POLICY IF EXISTS "Admin planning imports" ON public.guest_plan_imports;
CREATE POLICY "Admin planning imports" ON public.guest_plan_imports FOR SELECT TO authenticated USING(public.is_super_admin());
DROP POLICY IF EXISTS "Admin planning mappings" ON public.guest_plan_import_guests;
CREATE POLICY "Admin planning mappings" ON public.guest_plan_import_guests FOR SELECT TO authenticated USING(public.is_super_admin());

CREATE OR REPLACE FUNCTION public.admin_guest_preparations(p_page integer DEFAULT 1, p_filter text DEFAULT 'all', p_search text DEFAULT '')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public SET row_security=off AS $$
DECLARE result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_admin() THEN RAISE EXCEPTION 'admin_required' USING ERRCODE='42501'; END IF;
  IF p_page IS NULL OR p_filter IS NULL OR p_search IS NULL OR p_page NOT BETWEEN 1 AND 100000 OR p_filter NOT IN ('all','start_list','organize_list','accompany','prepare','clarify','overdue','unknown_dates','help') OR char_length(p_search)>100 THEN RAISE EXCEPTION 'invalid_filter' USING ERRCODE='22023'; END IF;
  WITH rows AS (
    SELECT p.owner_id,p.request_id,p.version,p.updated_at,p.order_created_at, u.full_name,u.email,
      l.phone, sr.brief, f.assigned_to,f.follow_up_at,
      p.document->'schedule' AS schedule,
      (SELECT min(x->>'date') FROM jsonb_array_elements(p.document->'schedule') x WHERE x->>'date'>=current_date::text) AS next_date,
      jsonb_array_length(p.document->'guests') AS invitations,
      (SELECT coalesce(sum((g->>'people')::integer),0) FROM jsonb_array_elements(p.document->'guests') g) AS people,
      public.guest_planning_category(coalesce(sr.brief,'{}'),jsonb_array_length(p.document->'guests'),
        (SELECT count(*)::integer FROM jsonb_array_elements(p.document->'guests') g WHERE jsonb_array_length(g->'ceremonies')=0),
        (SELECT count(*)::integer FROM jsonb_array_elements(p.document->'guests') g WHERE btrim(g->>'phone')='')) AS category
    FROM public.guest_plans p JOIN public.users u ON u.id=p.owner_id
    LEFT JOIN public.service_requests sr ON sr.id=p.request_id LEFT JOIN public.acquisition_leads l ON l.id=sr.lead_id
    LEFT JOIN public.guest_plan_followups f ON f.owner_id=p.owner_id
  ), filtered AS (
    SELECT * FROM rows WHERE
      (p_search='' OR position(lower(p_search) IN lower(coalesce(full_name,'')||' '||coalesce(email,'')||' '||coalesce(phone,'')))>0)
      AND (p_filter='all' OR category=p_filter
        OR (p_filter='overdue' AND follow_up_at<=now())
        OR (p_filter='unknown_dates' AND (jsonb_array_length(schedule)=0 OR EXISTS(SELECT 1 FROM jsonb_array_elements(schedule) x WHERE x->'date'='null')))
        OR (p_filter='help' AND brief->>'planningGoal'='help'))
  ) SELECT jsonb_build_object('total',(SELECT count(*) FROM filtered),'items',coalesce((SELECT jsonb_agg(to_jsonb(r)) FROM (SELECT * FROM filtered ORDER BY next_date NULLS LAST,updated_at DESC,owner_id OFFSET (p_page-1)*20 LIMIT 20) r),'[]')) INTO result;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.admin_followup_guest_plan(p_owner uuid,p_assigned uuid,p_follow_up timestamptz,p_note text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public SET row_security=off AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_admin() THEN RAISE EXCEPTION 'admin_required' USING ERRCODE='42501'; END IF;
  IF char_length(p_note)>2000 OR NOT EXISTS(SELECT 1 FROM public.guest_plans WHERE owner_id=p_owner)
    OR (p_assigned IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_assigned AND role IN ('staff','super_admin'))) THEN RAISE EXCEPTION 'invalid_followup' USING ERRCODE='22023'; END IF;
  INSERT INTO public.guest_plan_followups(owner_id,assigned_to,follow_up_at) VALUES(p_owner,p_assigned,p_follow_up)
    ON CONFLICT(owner_id) DO UPDATE SET assigned_to=excluded.assigned_to,follow_up_at=excluded.follow_up_at,updated_at=now();
  INSERT INTO public.guest_plan_activities(owner_id,actor_id,kind,note) VALUES(p_owner,auth.uid(),'followup',nullif(btrim(p_note),''));
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.admin_order_guest_plan(p_owner uuid,p_version integer,p_name text,p_phone text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public SET row_security=off AS $$
DECLARE p public.guest_plans; r uuid; q integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_admin() THEN RAISE EXCEPTION 'admin_required' USING ERRCODE='42501'; END IF;
  SELECT * INTO p FROM public.guest_plans WHERE owner_id=p_owner FOR UPDATE;
  IF p.owner_id IS NULL OR p_version IS NULL OR p.version<>p_version THEN RAISE EXCEPTION 'plan_conflict' USING ERRCODE='40001'; END IF;
  IF p.request_id IS NOT NULL THEN
    -- Only a confirmed request becomes a commercial discussion. No payment or event is activated.
    UPDATE public.service_requests SET commercial_status=CASE WHEN commercial_status='new' THEN 'discussion' ELSE commercial_status END WHERE id=p.request_id;
    r:=p.request_id;
  ELSE
    IF p_name IS NULL OR char_length(btrim(p_name)) NOT BETWEEN 1 AND 100 OR p_phone !~ '^\+[1-9][0-9]{7,14}$' OR p_phone IS NULL THEN RAISE EXCEPTION 'invalid_contact' USING ERRCODE='22023'; END IF;
    q:=nullif(jsonb_array_length(p.document->'guests'),0);
    SELECT request_id INTO r FROM public.submit_acquisition_request(gen_random_uuid(),p_name,p_phone,p_phone,true,'quick',
      jsonb_build_object('eventType','wedding','weddingSchedule',p.document->'schedule','planningGoal','create') || CASE WHEN q IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('quantityMode','exact','quantity',q) END,
      q,q,false,'{}','');
    UPDATE public.service_requests SET commercial_status='discussion' WHERE id=r;
    UPDATE public.guest_plans SET request_id=r WHERE owner_id=p_owner;
  END IF;
  UPDATE public.guest_plans SET order_created_at=coalesce(order_created_at,now()) WHERE owner_id=p_owner;
  INSERT INTO public.guest_plan_activities(owner_id,actor_id,kind,details) VALUES(p_owner,auth.uid(),'order',jsonb_build_object('request_id',r));
  RETURN r;
END $$;

CREATE OR REPLACE FUNCTION public.admin_import_guest_plan(p_owner uuid,p_version integer,p_ceremony text,p_event uuid,p_confirm boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public SET row_security=off AS $$
DECLARE p public.guest_plans; e public.events; sr public.service_requests; settings jsonb; section jsonb;
  g jsonb; t jsonb; table_name text; new_tables jsonb:='[]'; guest_rows jsonb:='[]';
  seats integer; existing_count integer; new_count integer:=0; skipped integer:=0; used integer; target uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_admin() THEN RAISE EXCEPTION 'admin_required' USING ERRCODE='42501'; END IF;
  IF p_ceremony NOT IN ('customary','civil','religious') OR p_ceremony IS NULL OR p_confirm IS NULL THEN RAISE EXCEPTION 'invalid_import' USING ERRCODE='22023'; END IF;
  -- Same owner lock as saves; same event lock as the existing guest insertion guard.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_owner::text,29));
  SELECT * INTO p FROM public.guest_plans WHERE owner_id=p_owner FOR UPDATE;
  IF p.owner_id IS NULL OR p_version IS NULL OR p.version<>p_version THEN RAISE EXCEPTION 'plan_conflict' USING ERRCODE='40001'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(p_event::text)::bigint);
  SELECT * INTO e FROM public.events WHERE id=p_event FOR UPDATE;
  SELECT * INTO sr FROM public.service_requests WHERE id=p.request_id FOR UPDATE;
  IF e.id IS NULL OR e.user_id IS DISTINCT FROM p_owner OR coalesce(e.is_blocked,false)
    OR coalesce(e.guest_limit,3)<=3 OR sr.id IS NULL OR sr.commercial_status<>'accepted'
    OR sr.payment_status NOT IN ('deposit_received','paid') THEN RAISE EXCEPTION 'order_not_authorized' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p.document->'schedule') c WHERE c->>'ceremony'=p_ceremony) THEN RAISE EXCEPTION 'missing_ceremony' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM public.guest_plan_imports WHERE (owner_id=p_owner AND ceremony=p_ceremony AND event_id<>p_event) OR (event_id=p_event AND (owner_id<>p_owner OR ceremony<>p_ceremony))) THEN RAISE EXCEPTION 'ceremony_already_mapped' USING ERRCODE='22023'; END IF;
  SELECT payload INTO settings FROM public.event_settings WHERE event_id=p_event FOR UPDATE;
  IF settings IS NULL THEN RAISE EXCEPTION 'missing_event_settings' USING ERRCODE='22023'; END IF;
  IF jsonb_typeof(coalesce(nullif(settings->'tables','null'::jsonb),'[]'::jsonb))<>'array' THEN RAISE EXCEPTION 'invalid_event_tables' USING ERRCODE='22023'; END IF;
  SELECT x INTO section FROM jsonb_array_elements(coalesce(p.document->'seating','[]')) x WHERE x->>'ceremony'=p_ceremony AND x->>'enabled'='true';
  PERFORM 1 FROM public.guests WHERE event_id=p_event FOR UPDATE;
  SELECT count(*) INTO existing_count FROM public.guests WHERE event_id=p_event;
  FOR g IN SELECT * FROM jsonb_array_elements(p.document->'guests') x WHERE x->'ceremonies' ? p_ceremony LOOP
    IF EXISTS(SELECT 1 FROM public.guest_plan_import_guests WHERE owner_id=p_owner AND ceremony=p_ceremony AND source_id=(g->>'id')::uuid) THEN skipped:=skipped+1; CONTINUE; END IF;
    IF EXISTS(SELECT 1 FROM public.guests WHERE event_id=p_event AND lower(btrim(name))=lower(btrim(g->>'name'))) THEN RAISE EXCEPTION 'guest_name_conflict' USING ERRCODE='22023'; END IF;
    table_name:=NULL;
    SELECT t0->>'name' INTO table_name FROM jsonb_array_elements(section->'tables') t0 JOIN jsonb_array_elements(section->'assignments') a ON a->'tableId'=t0->'id' WHERE a->'guestId'=g->'id';
    IF table_name IS NOT NULL THEN SELECT coalesce((SELECT x->>'name' FROM jsonb_array_elements(coalesce(nullif(settings->'tables','null'::jsonb),'[]'::jsonb)) x WHERE public.guest_plan_table_key(x->>'name')=public.guest_plan_table_key(table_name) LIMIT 1),table_name) INTO table_name; END IF;
    guest_rows:=guest_rows || jsonb_build_array(jsonb_build_object('name',g->>'name','people',(g->>'people')::integer,'group',g->>'group','table',table_name));
    new_count:=new_count+1;
  END LOOP;
  IF new_count+existing_count>e.guest_limit THEN RAISE EXCEPTION 'event_capacity_exceeded' USING ERRCODE='22023'; END IF;
  -- Only tables used by NEW guests are merged. Existing tables and guest edits are never overwritten.
  FOR t IN SELECT * FROM jsonb_array_elements(section->'tables') x WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(guest_rows) entry WHERE public.guest_plan_table_key(entry->>'table')=public.guest_plan_table_key(x->>'name')) LOOP
    SELECT coalesce(sum((entry->>'people')::integer),0)::integer INTO used FROM jsonb_array_elements(guest_rows) entry WHERE public.guest_plan_table_key(entry->>'table')=public.guest_plan_table_key(t->>'name');
    seats:=coalesce((t->>'capacity')::integer,used);
    IF EXISTS(SELECT 1 FROM public.guests WHERE event_id=p_event AND public.guest_plan_table_key(table_number)=public.guest_plan_table_key(t->>'name')) THEN
      SELECT used+coalesce(sum(coalesce(adults,1)+coalesce(children,0)),0)::integer INTO used FROM public.guests WHERE event_id=p_event AND public.guest_plan_table_key(table_number)=public.guest_plan_table_key(t->>'name');
    END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(nullif(settings->'tables','null'::jsonb),'[]'::jsonb)) x WHERE public.guest_plan_table_key(x->>'name')=public.guest_plan_table_key(t->>'name')) THEN
      SELECT (x->>'seats')::integer INTO seats FROM jsonb_array_elements(settings->'tables') x WHERE public.guest_plan_table_key(x->>'name')=public.guest_plan_table_key(t->>'name');
      IF seats IS NULL OR (t->>'capacity' IS NOT NULL AND seats<>(t->>'capacity')::integer) THEN RAISE EXCEPTION 'table_conflict' USING ERRCODE='22023'; END IF;
    ELSE new_tables:=new_tables || jsonb_build_array(jsonb_build_object('name',t->>'name','seats',seats)); END IF;
    IF used>seats THEN RAISE EXCEPTION 'table_capacity_exceeded' USING ERRCODE='22023'; END IF;
  END LOOP;
  IF p_confirm THEN
    INSERT INTO public.guest_plan_imports(owner_id,ceremony,event_id) VALUES(p_owner,p_ceremony,p_event) ON CONFLICT DO NOTHING;
    FOR g IN SELECT * FROM jsonb_array_elements(p.document->'guests') x WHERE x->'ceremonies' ? p_ceremony LOOP
      IF EXISTS(SELECT 1 FROM public.guest_plan_import_guests WHERE owner_id=p_owner AND ceremony=p_ceremony AND source_id=(g->>'id')::uuid) THEN CONTINUE; END IF;
      table_name:=NULL;
      SELECT t0->>'name' INTO table_name FROM jsonb_array_elements(section->'tables') t0 JOIN jsonb_array_elements(section->'assignments') a ON a->'tableId'=t0->'id' WHERE a->'guestId'=g->'id';
      IF table_name IS NOT NULL THEN SELECT coalesce((SELECT x->>'name' FROM jsonb_array_elements(coalesce(nullif(settings->'tables','null'::jsonb),'[]'::jsonb)) x WHERE public.guest_plan_table_key(x->>'name')=public.guest_plan_table_key(table_name) LIMIT 1),table_name) INTO table_name; END IF;
      target:=gen_random_uuid();
      INSERT INTO public.guests(id,event_id,name,phone,group_name,adults,children,status,table_number,token)
        VALUES(target,p_event,g->>'name',nullif(g->>'phone',''),nullif(g->>'group',''),(g->>'people')::integer,0,'pending',table_name,replace(gen_random_uuid()::text,'-',''));
      INSERT INTO public.guest_plan_import_guests(owner_id,ceremony,source_id,target_id) VALUES(p_owner,p_ceremony,(g->>'id')::uuid,target);
    END LOOP;
    IF jsonb_array_length(new_tables)>0 THEN UPDATE public.event_settings SET payload=jsonb_set(payload,'{tables}',coalesce(nullif(payload->'tables','null'::jsonb),'[]'::jsonb)||new_tables) WHERE event_id=p_event; END IF;
    INSERT INTO public.guest_plan_activities(owner_id,actor_id,kind,details) VALUES(p_owner,auth.uid(),'import',jsonb_build_object('event_id',p_event,'ceremony',p_ceremony,'version',p_version,'added',new_count,'skipped',skipped));
  END IF;
  RETURN jsonb_build_object('confirmed',p_confirm,'added',new_count,'skipped',skipped,'existing',existing_count,'limit',e.guest_limit,'guests',guest_rows,'newTables',new_tables,'eventId',e.id,'title',e.title,'ceremony',p_ceremony,'version',p_version);
END $$;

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
    stats.unassigned, stats.missing_phones) AS guidance_category,
  coalesce((p.owner_id IS NOT NULL OR sr.brief->>'planningGoal'='organize') AND p.order_created_at IS NULL AND sr.commercial_status<>'accepted' AND sr.payment_status='not_received',false) AS preparation_only
FROM public.service_requests sr JOIN public.acquisition_leads l ON l.id = sr.lead_id
LEFT JOIN public.guest_plans p ON p.request_id = sr.id
LEFT JOIN LATERAL (
  SELECT coalesce(sum((g->>'people')::integer),0)::integer AS people,
    count(*) FILTER (WHERE jsonb_array_length(g->'ceremonies') = 0)::integer AS unassigned,
    count(*) FILTER (WHERE btrim(g->>'phone') = '')::integer AS missing_phones
  FROM jsonb_array_elements(p.document->'guests') g
) stats ON p.owner_id IS NOT NULL;

REVOKE ALL ON FUNCTION public.admin_guest_preparations(integer,text,text),public.admin_followup_guest_plan(uuid,uuid,timestamptz,text),public.admin_order_guest_plan(uuid,integer,text,text),public.admin_import_guest_plan(uuid,integer,text,uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_guest_preparations(integer,text,text),public.admin_followup_guest_plan(uuid,uuid,timestamptz,text),public.admin_order_guest_plan(uuid,integer,text,text),public.admin_import_guest_plan(uuid,integer,text,uuid,boolean) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
