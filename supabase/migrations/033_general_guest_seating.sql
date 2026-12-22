-- Optional general seating. Existing ceremony placements, limits and permissions are unchanged.
BEGIN;
CREATE OR REPLACE FUNCTION public.valid_guest_plan(p jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE s jsonb; t jsonb; a jsonb;
BEGIN
  IF pg_column_size(p)>1048576 OR NOT public.valid_guest_plan_core(p - 'seating') THEN RETURN false; END IF;
  IF NOT (p ? 'seating') THEN RETURN true; END IF;
  IF jsonb_typeof(p->'seating') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'seating') > 4 THEN RETURN false; END IF;
  IF (SELECT count(DISTINCT x->>'ceremony') FROM jsonb_array_elements(p->'seating') x) <> jsonb_array_length(p->'seating') THEN RETURN false; END IF;
  FOR s IN SELECT * FROM jsonb_array_elements(p->'seating') LOOP
    IF jsonb_typeof(s) <> 'object' OR (s-ARRAY['ceremony','enabled','tables','assignments']) <> '{}'::jsonb
      OR s->>'ceremony' IS NULL
      OR (s->>'ceremony' <> 'general' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p->'schedule') x WHERE x->'ceremony'=s->'ceremony'))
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
        OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p->'guests') g WHERE g->'id'=a->'guestId' AND (s->>'ceremony'='general' OR g->'ceremonies' ? (s->>'ceremony'))) THEN RETURN false; END IF;
    END LOOP;
  END LOOP;
  RETURN true;
EXCEPTION WHEN OTHERS THEN RETURN false;
END $$;

-- Preserve existing authorization, preview and confirmation logic.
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
  SELECT x INTO section FROM jsonb_array_elements(coalesce(p.document->'seating','[]')) x
    WHERE x->>'ceremony' IN (p_ceremony,'general')
    ORDER BY (x->>'ceremony'=p_ceremony) DESC LIMIT 1;
  -- An explicitly disabled ceremony placement must not fall back to the general plan.
  IF section->>'enabled' IS DISTINCT FROM 'true' THEN section:=NULL; END IF;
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

-- Preserve existing authorization, preview and confirmation logic.
CREATE OR REPLACE FUNCTION public.sync_own_guest_plan(p_version integer,p_ceremony text,p_event uuid,p_confirm boolean DEFAULT false,p_expected text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public SET row_security=off AS $$
DECLARE p_owner uuid:=auth.uid(); p public.guest_plans; e public.events; settings jsonb; section jsonb;
  g jsonb; t jsonb; table_name text; new_tables jsonb:='[]'; guest_rows jsonb:='[]';
  seats integer; existing_count integer; new_count integer:=0; skipped integer:=0; used integer; target uuid; matched integer:=0; linked_rows jsonb:='[]'; matches integer; signature text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'authentication_required' USING ERRCODE='42501'; END IF;
  IF p_ceremony NOT IN ('customary','civil','religious') OR p_ceremony IS NULL OR p_confirm IS NULL THEN RAISE EXCEPTION 'invalid_import' USING ERRCODE='22023'; END IF;
  -- Same owner lock as saves; same event lock as the existing guest insertion guard.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_owner::text,29));
  SELECT * INTO p FROM public.guest_plans WHERE owner_id=p_owner FOR UPDATE;
  IF p.owner_id IS NULL OR p_version IS NULL OR p.version<>p_version THEN RAISE EXCEPTION 'plan_conflict' USING ERRCODE='40001'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(p_event::text)::bigint);
  SELECT * INTO e FROM public.events WHERE id=p_event FOR UPDATE;
  IF e.id IS NULL OR e.user_id IS DISTINCT FROM p_owner OR coalesce(e.is_blocked,false)
    OR coalesce(e.guest_limit,3)<=3 THEN RAISE EXCEPTION 'order_not_authorized' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p.document->'schedule') c WHERE c->>'ceremony'=p_ceremony) THEN RAISE EXCEPTION 'missing_ceremony' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM public.guest_plan_imports WHERE (owner_id=p_owner AND ceremony=p_ceremony AND event_id<>p_event) OR (event_id=p_event AND (owner_id<>p_owner OR ceremony<>p_ceremony))) THEN RAISE EXCEPTION 'ceremony_already_mapped' USING ERRCODE='22023'; END IF;
  SELECT payload INTO settings FROM public.event_settings WHERE event_id=p_event FOR UPDATE;
  IF settings IS NULL THEN RAISE EXCEPTION 'missing_event_settings' USING ERRCODE='22023'; END IF;
  IF jsonb_typeof(coalesce(nullif(settings->'tables','null'::jsonb),'[]'::jsonb))<>'array' THEN RAISE EXCEPTION 'invalid_event_tables' USING ERRCODE='22023'; END IF;
  SELECT x INTO section FROM jsonb_array_elements(coalesce(p.document->'seating','[]')) x
    WHERE x->>'ceremony' IN (p_ceremony,'general')
    ORDER BY (x->>'ceremony'=p_ceremony) DESC LIMIT 1;
  -- An explicitly disabled ceremony placement must not fall back to the general plan.
  IF section->>'enabled' IS DISTINCT FROM 'true' THEN section:=NULL; END IF;
  PERFORM 1 FROM public.guests WHERE event_id=p_event FOR UPDATE;
  SELECT count(*) INTO existing_count FROM public.guests WHERE event_id=p_event;
  FOR g IN SELECT * FROM jsonb_array_elements(p.document->'guests') x WHERE x->'ceremonies' ? p_ceremony LOOP
    IF EXISTS(SELECT 1 FROM public.guest_plan_import_guests WHERE owner_id=p_owner AND ceremony=p_ceremony AND source_id=(g->>'id')::uuid) THEN skipped:=skipped+1; CONTINUE; END IF;
    SELECT count(*),min(id::text)::uuid INTO matches,target FROM public.guests WHERE event_id=p_event AND lower(btrim(name))=lower(btrim(g->>'name'));
    IF matches>0 THEN
      IF matches<>1 OR (SELECT count(*) FROM jsonb_array_elements(p.document->'guests') source WHERE source->'ceremonies' ? p_ceremony AND lower(btrim(source->>'name'))=lower(btrim(g->>'name')))<>1
      OR EXISTS(SELECT 1 FROM public.guest_plan_import_guests WHERE target_id=target AND source_id<>(g->>'id')::uuid) THEN RAISE EXCEPTION 'guest_name_conflict' USING ERRCODE='22023'; END IF;
      linked_rows:=linked_rows||jsonb_build_array(jsonb_build_object('source',(g->>'id')::uuid,'target',target,'name',g->>'name'));
      matched:=matched+1;CONTINUE;
    END IF;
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
  signature:=md5(jsonb_build_object('version',p_version,'event',p_event,'ceremony',p_ceremony,'guests',guest_rows,'linked',linked_rows,'existing',existing_count,'tables',settings->'tables','newTables',new_tables,'limit',e.guest_limit)::text);
  IF p_confirm AND (p_expected IS NULL OR p_expected<>signature) THEN RAISE EXCEPTION 'sync_preview_changed' USING ERRCODE='40001'; END IF;
  IF p_confirm THEN
    INSERT INTO public.guest_plan_imports(owner_id,ceremony,event_id) VALUES(p_owner,p_ceremony,p_event) ON CONFLICT DO NOTHING;
    FOR g IN SELECT * FROM jsonb_array_elements(linked_rows) LOOP
      INSERT INTO public.guest_plan_import_guests(owner_id,ceremony,source_id,target_id) VALUES(p_owner,p_ceremony,(g->>'source')::uuid,(g->>'target')::uuid);
    END LOOP;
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
    INSERT INTO public.guest_plan_activities(owner_id,actor_id,kind,details) VALUES(p_owner,auth.uid(),'import',jsonb_build_object('event_id',p_event,'ceremony',p_ceremony,'version',p_version,'added',new_count,'skipped',skipped,'matched',matched));
  END IF;
  RETURN jsonb_build_object('signature',signature,'confirmed',p_confirm,'added',new_count,'skipped',skipped,'matched',matched,'matchedGuests',linked_rows,'existing',existing_count,'limit',e.guest_limit,'guests',guest_rows,'newTables',new_tables,'eventId',e.id,'title',e.title,'ceremony',p_ceremony,'version',p_version);
END $$;

REVOKE ALL ON FUNCTION public.sync_own_guest_plan(integer,text,uuid,boolean,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.sync_own_guest_plan(integer,text,uuid,boolean,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
