import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { isSupabaseReady } from '@/config/supabase';

export function acquisitionMutationOriginResponse(request: Request) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: 'Origine de la modification non autorisée.' }, { status: 403 });
  }
  return null;
}

export async function requireAcquisitionAdmin() {
  if (!isSupabaseReady()) {
    return {
      supabase: null,
      response: NextResponse.json({ error: 'Le service de demandes est indisponible.' }, { status: 503 }),
    };
  }

  const { supabase, user } = await createClient();
  if (!user) {
    return {
      supabase: null,
      response: NextResponse.json({ error: 'Authentification requise.' }, { status: 401 }),
    };
  }

  const { data, error } = await supabase
    .from('users')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();

  if (error) {
    return {
      supabase: null,
      response: NextResponse.json({ error: 'Impossible de vérifier les droits d’accès.' }, { status: 503 }),
    };
  }
  if (data?.role !== 'super_admin') {
    return {
      supabase: null,
      response: NextResponse.json({ error: 'Accès réservé à l’équipe autorisée.' }, { status: 403 }),
    };
  }

  return { supabase, user, response: null };
}
