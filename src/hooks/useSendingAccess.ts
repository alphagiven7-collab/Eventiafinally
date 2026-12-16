'use client';
import { useEffect, useState } from 'react';
import { useAuth } from '@/providers/auth-provider';
import { createClient } from '@/lib/supabase/client';
import { isSupabaseReady } from '@/config/supabase';
export function useSendingAccess() {
  const { user, loading } = useAuth();
  const [checked, setChecked] = useState<{ id: string; allowed: boolean; admin: boolean } | null>(null);
  useEffect(() => {
    if (loading || !user?.id || !isSupabaseReady()) return;
    let active = true;
    const client = createClient();
    const refresh = () => {
      void Promise.all([
        client.from('users').select('role').eq('id', user.id).maybeSingle(),
        client.from('events').select('id,guest_limit,is_blocked').eq('user_id', user.id),
      ])
        .then(([profile, events]) => {
          if (!active) return;
          const admin = !profile.error && profile.data?.role === 'super_admin';
          setChecked({
            id: user.id,
            admin,
            allowed:
              admin ||
              (!events.error &&
                (events.data || []).some((e) => Number(e.guest_limit) > 3 && e.is_blocked !== true)),
          });
        })
        .catch(() => {
          if (active) setChecked({ id: user.id, admin: false, allowed: false });
        });
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
    };
  }, [user?.id, loading]);
  return {
    allowed: !!user && checked?.id === user.id && checked.allowed,
    admin: !!user && checked?.id === user.id && checked.admin,
    loading: loading || (!!user && checked?.id !== user.id),
  };
}
