import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { isSupabaseReady } from '@/config/supabase';
export const dynamic = 'force-dynamic';
export default async function SendingLayout({ children }: { children: React.ReactNode }) {
  if (!isSupabaseReady()) redirect('/ma-liste');
  const { user, supabase } = await createClient();
  if (!user) redirect('/auth/login?redirect=%2Fma-liste');
  const profile = await supabase.from('users').select('role').eq('id', user.id).maybeSingle();
  if (profile.data?.role === 'super_admin') return children;
  const events = await supabase.from('events').select('id,guest_limit,is_blocked').eq('user_id', user.id);
  if (events.error || !(events.data || []).some((e) => Number(e.guest_limit) > 3 && e.is_blocked !== true))
    redirect('/ma-liste');
  return children;
}
