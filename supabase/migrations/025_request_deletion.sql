-- The existing "Admins manage service requests" RLS policy restricts every
-- operation to public.is_super_admin(). Activities are removed by the existing
-- request_id ON DELETE CASCADE; acquisition_leads are deliberately retained.
GRANT DELETE ON public.service_requests TO authenticated;

NOTIFY pgrst, 'reload schema';
