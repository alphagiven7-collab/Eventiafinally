-- Keep event owners in control while allowing super-admins to manage every event.

DROP POLICY IF EXISTS "Users view own events" ON public.events;
DROP POLICY IF EXISTS "Users can view own events" ON public.events;
DROP POLICY IF EXISTS "Anyone can view published events" ON public.events;
DROP POLICY IF EXISTS "Super admin reads all events" ON public.events;
CREATE POLICY "Users view own events" ON public.events
  FOR SELECT
  USING (
    public.is_super_admin()
    OR auth.uid() = user_id
    OR (is_published = true AND COALESCE(is_blocked, false) = false)
  );

DROP POLICY IF EXISTS "Super admin inserts events" ON public.events;
CREATE POLICY "Super admin inserts events" ON public.events
  FOR INSERT
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "Super admin updates events" ON public.events;
CREATE POLICY "Super admin updates events" ON public.events
  FOR UPDATE
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "Super admin deletes events" ON public.events;
CREATE POLICY "Super admin deletes events" ON public.events
  FOR DELETE
  USING (public.is_super_admin());

DROP POLICY IF EXISTS "Super admin manages event settings" ON public.event_settings;
CREATE POLICY "Super admin manages event settings" ON public.event_settings
  FOR ALL
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "Super admin manages guests" ON public.guests;
CREATE POLICY "Super admin manages guests" ON public.guests
  FOR ALL
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

NOTIFY pgrst, 'reload schema';
