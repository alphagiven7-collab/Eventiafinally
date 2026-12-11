'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { isSupabaseReady } from '@/config/supabase';
import { useAuth } from '@/providers/auth-provider';
import AdminAccess from '@/components/admin/AdminAccess';

interface ProtectedRouteProps {
  children: React.ReactNode;
  requireAdmin?: boolean;
}

export default function ProtectedRoute({
  children,
  requireAdmin = false,
}: ProtectedRouteProps) {
  const [verification, setVerification] = useState<{ userId: string; retry: number; allowed: boolean } | null>(null);
  const [retry, setRetry] = useState(0);
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  useEffect(() => {
    if (authLoading) return;

    if (!user) {
      router.push('/auth/login');
      return;
    }

    if (!requireAdmin || !isSupabaseReady()) return;

    let cancelled = false;
    const supabase = createClient();
    supabase
      .from('users')
      .select('role')
      .eq('id', user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        setVerification({ userId: user.id, retry, allowed: !error && data?.role === 'super_admin' });
      }, () => {
        if (!cancelled) setVerification({ userId: user.id, retry, allowed: false });
      });

    return () => {
      cancelled = true;
    };
  }, [user, router, requireAdmin, authLoading, retry]);

  const status = authLoading || !user ? 'checking'
    : !requireAdmin ? 'allowed'
    : !isSupabaseReady() ? 'blocked'
    : verification?.userId === user.id && verification.retry === retry
      ? verification.allowed ? 'allowed' : 'blocked'
      : 'checking';

  if (authLoading || status === 'checking') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <div className="w-12 h-12 border-4 border-violet-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (requireAdmin && status === 'blocked') {
    return (
      <AdminAccess
        email={user?.email}
        onRetry={() => {
          setRetry((count) => count + 1);
        }}
      />
    );
  }

  return <>{children}</>;
}
