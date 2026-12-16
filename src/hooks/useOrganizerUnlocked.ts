'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/providers/auth-provider';
import { createClient } from '@/lib/supabase/client';
import { isSupabaseReady } from '@/config/supabase';
import { isFreeGuestTier } from '@/lib/pricing/tier';

/** Vrai si l’organisateur a au moins un événement débloqué (limite au-delà de l’essai). */
export function useOrganizerUnlocked(): boolean | null {
  const { user, loading } = useAuth();
  const [result, setResult] = useState<{ userId: string; unlocked: boolean } | null>(null);
  const userId = user?.id;

  useEffect(() => {
    if (loading) return;
    if (!userId || !isSupabaseReady()) return;
    let cancelled = false;
    void createClient()
      .from('events')
      .select('guest_limit,is_blocked')
      .eq('user_id', userId)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setResult({ userId, unlocked: false });
          return;
        }
        const paid = (data || []).some((row) => !isFreeGuestTier(row.guest_limit) && row.is_blocked !== true);
        setResult({ userId, unlocked: paid });
      });
    return () => {
      cancelled = true;
    };
  }, [userId, loading]);

  if (loading) return null;
  if (!userId || !isSupabaseReady()) return false;
  return result?.userId === userId ? result.unlocked : null;
}
