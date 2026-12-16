-- Apply after 029 and 030, after verifying a backup.
-- Applying this script does not delete data. It enables the next daily Production cron
-- to archive past eligible invitations and irreversibly purge their media after 3 full days.
-- Unknown dates, drafts, blocked/ambiguous ceremonies and still-referenced files are preserved.
BEGIN;
CREATE TABLE IF NOT EXISTS public.celebrated_events (
  event_id uuid PRIMARY KEY, celebrated_date date NOT NULL,
  archived_at timestamptz NOT NULL DEFAULT now(), media_purged_at timestamptz
);
ALTER TABLE public.celebrated_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.celebrated_events FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.celebrated_events TO authenticated;
DROP POLICY IF EXISTS "Admins read anonymous celebration counts" ON public.celebrated_events;
CREATE POLICY "Admins read anonymous celebration counts" ON public.celebrated_events FOR SELECT TO authenticated USING(public.is_super_admin());
CREATE TABLE IF NOT EXISTS public.media_cleanup_queue (
  url text PRIMARY KEY, owner_hint uuid, created_at timestamptz NOT NULL DEFAULT now(), last_checked_at timestamptz NOT NULL DEFAULT 'epoch',
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','deleted','shared','external','invalid'))
);
ALTER TABLE public.media_cleanup_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.media_cleanup_queue FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.media_cleanup_queue,public.celebrated_events TO service_role;

CREATE OR REPLACE FUNCTION public.retention_strip_media(p jsonb, media boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path=public AS $$
DECLARE result jsonb; k text; v jsonb;
BEGIN
 IF p IS NULL THEN RETURN NULL; END IF;
 IF jsonb_typeof(p)='object' THEN
   result := '{}';
   FOR k,v IN SELECT * FROM jsonb_each(p) LOOP
     result := result || jsonb_build_object(k,public.retention_strip_media(v, media OR lower(k) IN
       ('cover_image','hero_image','welcome_image','heroimage','welcomeimage','aboutimage','bestphotos','cardphotos','dressimages','mapimage','ogshareimage','groommotifimage','bridemotifimage','musicurl','audiourl','photourl','imageurl')));
   END LOOP; RETURN result;
 ELSIF jsonb_typeof(p)='array' THEN
   SELECT coalesce(jsonb_agg(public.retention_strip_media(value,media)),'[]') INTO result FROM jsonb_array_elements(p); RETURN result;
 ELSIF jsonb_typeof(p)='string' AND (media OR (p#>>'{}') ~* '^data:(image|audio)/') THEN RETURN '""'::jsonb;
 END IF; RETURN p;
END $$;
CREATE OR REPLACE FUNCTION public.retention_queue_media(p jsonb, p_owner uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v jsonb; k text;
BEGIN
 IF jsonb_typeof(p)='object' THEN
   FOR k,v IN SELECT * FROM jsonb_each(p) LOOP PERFORM public.retention_queue_media(v,p_owner); END LOOP;
 ELSIF jsonb_typeof(p)='array' THEN
   FOR v IN SELECT * FROM jsonb_array_elements(p) LOOP PERFORM public.retention_queue_media(v,p_owner); END LOOP;
 ELSIF jsonb_typeof(p)='string' AND (p#>>'{}') ~ '^https?://' AND (p#>>'{}') LIKE '%/storage/v1/object/%' THEN
   INSERT INTO public.media_cleanup_queue(url,owner_hint) VALUES(p#>>'{}',p_owner) ON CONFLICT(url) DO UPDATE SET owner_hint=coalesce(media_cleanup_queue.owner_hint,excluded.owner_hint),state=CASE WHEN media_cleanup_queue.state='deleted' THEN 'pending' ELSE media_cleanup_queue.state END;
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.retention_queue_media(jsonb,uuid) FROM PUBLIC,anon,authenticated;

-- Only unambiguous single-ceremony invitations are automatically eligible.
-- null payloads must remain eligible, not silently disappear from the predicate.
CREATE OR REPLACE FUNCTION public.retention_event_is_single(p jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE k text;
BEGIN
 FOREACH k IN ARRAY ARRAY['weddingSchedule','ceremonies','schedule'] LOOP
  IF jsonb_typeof(p->k)='array' AND jsonb_array_length(p->k)>1 THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
END $$;
CREATE OR REPLACE FUNCTION public.run_event_retention()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE e record; s public.event_settings; n integer:=0; purged integer:=0; skipped integer:=0; clean jsonb;
BEGIN
 IF NOT pg_try_advisory_xact_lock(310031) THEN RETURN jsonb_build_object('busy',true); END IF;
 FOR e IN SELECT * FROM public.events WHERE event_date IS NOT NULL AND event_date::date < (now() AT TIME ZONE 'UTC')::date AND (is_published=true AND coalesce(is_blocked,false)=false OR EXISTS(SELECT 1 FROM public.celebrated_events c WHERE c.event_id=events.id)) AND NOT EXISTS(SELECT 1 FROM public.celebrated_events c WHERE c.event_id=events.id AND c.media_purged_at IS NOT NULL) ORDER BY event_date LIMIT 1000 FOR UPDATE LOOP
   SELECT * INTO s FROM public.event_settings WHERE event_id=e.id FOR UPDATE;
   IF NOT public.retention_event_is_single(s.payload) THEN skipped:=skipped+1; CONTINUE; END IF;
   IF EXISTS(SELECT 1 FROM jsonb_each(coalesce(s.payload,'{}')) field
     CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN field.key IN('weddingSchedule','ceremonies','schedule') AND jsonb_typeof(field.value)='array' THEN field.value ELSE '[]' END) schedule
     WHERE nullif(schedule->>'date','') IS NULL OR schedule->>'date' !~ '^\d{4}-\d{2}-\d{2}$' OR schedule->>'date' >= to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD')) THEN skipped:=skipped+1; CONTINUE; END IF;
   -- An unfinished related preparation is not a reliable media assignment: do not guess.
   IF EXISTS(SELECT 1 FROM public.guest_plan_imports i JOIN public.guest_plans p ON p.owner_id=i.owner_id
      CROSS JOIN LATERAL jsonb_array_elements(p.document->'schedule') schedule
      WHERE i.event_id=e.id AND schedule->>'ceremony'=i.ceremony
        AND (nullif(schedule->>'date','') IS NULL OR (schedule->>'date')::date >= (now() AT TIME ZONE 'UTC')::date)) THEN
      skipped:=skipped+1; CONTINUE;
   END IF;
   INSERT INTO public.celebrated_events(event_id,celebrated_date) VALUES(e.id,e.event_date::date) ON CONFLICT DO NOTHING;
   UPDATE public.events SET is_published=false WHERE id=e.id AND is_published=true;
   n:=n+1;
   IF (e.event_date::date+4)::timestamp AT TIME ZONE 'UTC' > now() THEN CONTINUE; END IF;
   IF EXISTS(SELECT 1 FROM public.celebrated_events WHERE event_id=e.id AND media_purged_at IS NOT NULL) THEN CONTINUE; END IF;
   PERFORM public.retention_queue_media(to_jsonb(e),e.user_id);
   PERFORM public.retention_queue_media(to_jsonb(s),e.user_id);
   UPDATE public.events SET cover_image=NULL, updated_at=now() WHERE id=e.id;
   IF s.event_id IS NOT NULL THEN
     -- Retain all non-media configuration, texts and statistics.
     clean:=public.retention_strip_media(to_jsonb(s));
     UPDATE public.event_settings SET payload=clean->'payload',branding=clean->'branding',ambiance=clean->'ambiance',updated_at=now() WHERE event_id=e.id;
   END IF;
   UPDATE public.celebrated_events SET media_purged_at=now() WHERE event_id=e.id;
   purged:=purged+1;
 END LOOP;
 RETURN jsonb_build_object('archived',n,'purged',purged,'ambiguous',skipped);
END $$;
REVOKE ALL ON FUNCTION public.run_event_retention() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.run_event_retention() TO service_role;

CREATE OR REPLACE FUNCTION public.retention_file_key(p_url text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path=public AS $$
DECLARE raw text; bytes bytea := ''::bytea; i integer:=1; ch text;
BEGIN
 raw:=substring(p_url from '/storage/v1/object/(?:public|sign|authenticated)/([^?#]+)');
 IF raw IS NULL THEN RETURN NULL; END IF;
 WHILE i<=length(raw) LOOP
  ch:=substring(raw from i for 1);
  IF ch='%' THEN
   IF substring(raw from i+1 for 2) !~ '^[0-9A-Fa-f]{2}$' THEN RETURN NULL; END IF;
   bytes:=bytes||decode(substring(raw from i+1 for 2),'hex'); i:=i+3;
  ELSE bytes:=bytes||convert_to(ch,'UTF8'); i:=i+1; END IF;
 END LOOP;
 RETURN '/'||convert_from(bytes,'UTF8');
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION public.retention_media_referenced(p_url text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE found boolean;
BEGIN
 SELECT EXISTS(SELECT 1 FROM (
  SELECT jsonb_path_query(to_jsonb(e),'$.** ? (@.type() == "string")') value FROM public.events e
  UNION ALL SELECT jsonb_path_query(to_jsonb(s),'$.** ? (@.type() == "string")') FROM public.event_settings s
  UNION ALL SELECT jsonb_path_query(to_jsonb(u),'$.** ? (@.type() == "string")') FROM public.users u
  UNION ALL SELECT jsonb_path_query(document,'$.** ? (@.type() == "string")') FROM public.guest_plans
 ) refs WHERE public.retention_file_key(value#>>'{}')=p_url) INTO found;
 IF found THEN RETURN true; END IF;
 IF to_regclass('public.templates') IS NOT NULL THEN
  EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.templates t CROSS JOIN LATERAL jsonb_path_query(to_jsonb(t),''$.** ? (@.type() == "string")'') ref WHERE public.retention_file_key(ref#>>''{}'')=$1)' INTO found USING p_url;
 END IF;
 RETURN coalesce(found,false);
END $$;
REVOKE ALL ON FUNCTION public.retention_media_referenced(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.retention_media_referenced(text) TO service_role;

-- A URL alone is never proof of ownership. Match the real Storage owner before removal.
CREATE OR REPLACE FUNCTION public.retention_owned_storage_object(p_url text,p_bucket text,p_path text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE result boolean;
BEGIN
 IF to_regclass('storage.objects') IS NULL THEN RETURN false; END IF;
 EXECUTE 'SELECT EXISTS(SELECT 1 FROM storage.objects o JOIN public.media_cleanup_queue q
 ON q.url=$1 AND q.owner_hint IS NOT NULL AND q.owner_hint::text=coalesce(to_jsonb(o)->>''owner_id'',to_jsonb(o)->>''owner'')
 WHERE o.bucket_id=$2 AND o.name=$3)' INTO result USING p_url,p_bucket,p_path;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.retention_owned_storage_object(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.retention_owned_storage_object(text,text,text) TO service_role;

-- Preview and delete use the same scope; confirmation is checked again by the server.
CREATE OR REPLACE FUNCTION public.admin_delete_records(p_kind text,p_ids uuid[],p_clients boolean DEFAULT false,p_confirm boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE owners uuid[]; reqs uuid[]; leads uuid[]; names jsonb; e record;
BEGIN
 IF NOT coalesce(public.is_super_admin(),false) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 IF p_kind IS NULL OR p_ids IS NULL OR p_kind NOT IN ('requests','preparations') OR cardinality(p_ids) NOT BETWEEN 1 AND 100 OR array_position(p_ids,NULL) IS NOT NULL THEN RAISE EXCEPTION 'invalid_selection' USING ERRCODE='22023'; END IF;
 IF p_kind='requests' THEN
   SELECT array_agg(DISTINCT id),jsonb_agg(jsonb_build_object('id',id,'name','Demande '||left(id::text,8))) INTO reqs,names FROM public.service_requests WHERE id=ANY(p_ids);
   SELECT array_agg(owner_id) INTO owners FROM public.guest_plans WHERE request_id=ANY(reqs);
 ELSE
   SELECT array_agg(DISTINCT owner_id),array_agg(request_id),jsonb_agg(jsonb_build_object('id',owner_id,'name',coalesce(u.full_name,'Compte client'))) INTO owners,reqs,names
   FROM public.guest_plans p LEFT JOIN public.users u ON u.id=p.owner_id WHERE owner_id=ANY(p_ids);
 END IF;
 IF jsonb_array_length(coalesce(names,'[]'))<>(SELECT count(DISTINCT x) FROM unnest(p_ids) x) THEN RAISE EXCEPTION 'selection_changed' USING ERRCODE='40001'; END IF;
 IF p_clients AND EXISTS(SELECT 1 FROM unnest(owners) selected(id) LEFT JOIN public.users u ON u.id=selected.id WHERE u.id IS NULL OR u.role IS DISTINCT FROM 'organizer' OR u.id=auth.uid()) THEN RAISE EXCEPTION 'protected_account' USING ERRCODE='42501'; END IF;
 IF NOT coalesce(p_confirm,false) THEN RETURN jsonb_build_object('items',names,'clients',coalesce(cardinality(owners),0),'events',CASE WHEN p_clients THEN (SELECT count(*) FROM public.events WHERE user_id=ANY(owners)) ELSE 0 END); END IF;
 -- Never guess an account from a telephone number. Only explicit ownership links count.
 IF p_clients THEN
   SELECT array_agg(DISTINCT lead_id) INTO leads FROM public.service_requests WHERE id=ANY(reqs) OR id IN(SELECT request_id FROM public.guest_plans WHERE owner_id=ANY(owners));
   FOR e IN SELECT * FROM public.events WHERE user_id=ANY(owners) FOR UPDATE LOOP
     IF e.event_date IS NOT NULL AND e.event_date::date < (now() AT TIME ZONE 'UTC')::date AND e.is_published=true AND coalesce(e.is_blocked,false)=false AND public.retention_event_is_single((SELECT payload FROM public.event_settings WHERE event_id=e.id)) THEN
       INSERT INTO public.celebrated_events(event_id,celebrated_date) VALUES(e.id,e.event_date::date) ON CONFLICT DO NOTHING;
     END IF;
     PERFORM public.retention_queue_media(to_jsonb(e),e.user_id);
     PERFORM public.retention_queue_media((SELECT to_jsonb(s) FROM public.event_settings s WHERE s.event_id=e.id),e.user_id);
   END LOOP;
   -- Remove linked acquisition requests before plans so their explicit ownership is not lost.
   DELETE FROM public.service_requests WHERE id IN(SELECT request_id FROM public.guest_plans WHERE owner_id=ANY(owners));
   DELETE FROM public.events WHERE user_id=ANY(owners);
   DELETE FROM public.guest_plans WHERE owner_id=ANY(owners);
   PERFORM public.retention_queue_media(to_jsonb(u),u.id) FROM public.users u WHERE id=ANY(owners);
   DELETE FROM public.users WHERE id=ANY(owners);
   DELETE FROM auth.users WHERE id=ANY(owners);

 ELSE
   IF p_kind='preparations' THEN DELETE FROM public.guest_plans WHERE owner_id=ANY(p_ids); END IF;
 END IF;
 IF p_kind='requests' THEN DELETE FROM public.service_requests WHERE id=ANY(p_ids); END IF;
 IF p_clients THEN DELETE FROM public.acquisition_leads l WHERE id=ANY(leads) AND NOT EXISTS(SELECT 1 FROM public.service_requests r WHERE r.lead_id=l.id); END IF;
 RETURN jsonb_build_object('ok',true,'deleted',jsonb_array_length(names));
END $$;
REVOKE ALL ON FUNCTION public.admin_delete_records(text,uuid[],boolean,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_records(text,uuid[],boolean,boolean) TO authenticated;
CREATE OR REPLACE FUNCTION public.retention_recheck_settings()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF (OLD.payload IS DISTINCT FROM NEW.payload OR OLD.branding IS DISTINCT FROM NEW.branding OR OLD.ambiance IS DISTINCT FROM NEW.ambiance)
 AND EXISTS(SELECT 1 FROM public.celebrated_events WHERE event_id=NEW.event_id AND media_purged_at IS NOT NULL) THEN
   UPDATE public.celebrated_events SET media_purged_at=NULL WHERE event_id=NEW.event_id;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS retention_recheck_settings ON public.event_settings;
CREATE TRIGGER retention_recheck_settings AFTER UPDATE ON public.event_settings FOR EACH ROW EXECUTE FUNCTION public.retention_recheck_settings();
-- Preserve counts and queue files even when an existing admin deletes an invitation elsewhere.
CREATE OR REPLACE FUNCTION public.retention_before_event_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF OLD.event_date IS NOT NULL AND OLD.event_date::date < (now() AT TIME ZONE 'UTC')::date AND OLD.is_published=true AND coalesce(OLD.is_blocked,false)=false
 AND public.retention_event_is_single((SELECT payload FROM public.event_settings WHERE event_id=OLD.id)) THEN
  INSERT INTO public.celebrated_events(event_id,celebrated_date) VALUES(OLD.id,OLD.event_date::date) ON CONFLICT DO NOTHING;
 END IF;
 PERFORM public.retention_queue_media(to_jsonb(OLD),OLD.user_id);
 PERFORM public.retention_queue_media((SELECT to_jsonb(s) FROM public.event_settings s WHERE event_id=OLD.id),OLD.user_id);
 RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS retention_before_event_delete ON public.events;
CREATE TRIGGER retention_before_event_delete BEFORE DELETE ON public.events FOR EACH ROW EXECUTE FUNCTION public.retention_before_event_delete();
CREATE OR REPLACE FUNCTION public.retention_before_settings_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN PERFORM public.retention_queue_media(to_jsonb(OLD),(SELECT user_id FROM public.events WHERE id=OLD.event_id)); RETURN OLD; END $$;
DROP TRIGGER IF EXISTS retention_before_settings_delete ON public.event_settings;
CREATE TRIGGER retention_before_settings_delete BEFORE DELETE ON public.event_settings FOR EACH ROW EXECUTE FUNCTION public.retention_before_settings_delete();
NOTIFY pgrst, 'reload schema';
COMMIT;
