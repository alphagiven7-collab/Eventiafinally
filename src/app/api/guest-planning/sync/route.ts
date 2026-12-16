import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { isSupabaseReady } from '@/config/supabase';
import { acquisitionMutationOriginResponse } from '@/lib/acquisition/server';
import { planningAdminErrors } from '@/lib/guest-planning/admin';
const headers = { 'Cache-Control': 'private, no-store' };
const schema = z
  .object({
    eventId: z.string().uuid(),
    ceremony: z.enum(['customary', 'civil', 'religious']),
    version: z.number().int().positive(),
    confirmed: z.boolean(),
    previewSignature: z
      .string()
      .regex(/^[a-f0-9]{32}$/)
      .optional(),
  })
  .strict()
  .refine((b) => !b.confirmed || !!b.previewSignature);
export async function GET() {
  if (!isSupabaseReady()) return NextResponse.json({ error: 'Service indisponible.' }, { status: 503 });
  const { user, supabase } = await createClient();
  if (!user) return NextResponse.json({ error: 'Connexion requise.' }, { status: 401 });
  const { data, error } = await supabase
    .from('events')
    .select('id,title,guest_limit,is_blocked,event_date')
    .eq('user_id', user.id)
    .gt('guest_limit', 3)
    .or('is_blocked.is.null,is_blocked.eq.false')
    .order('created_at', { ascending: false });
  if (error) return NextResponse.json({ error: 'Impossible de vérifier vos invitations.' }, { status: 503 });
  return NextResponse.json({ events: data || [] }, { headers });
}
export async function POST(request: Request) {
  const origin = acquisitionMutationOriginResponse(request);
  if (origin) return origin;
  if (!isSupabaseReady()) return NextResponse.json({ error: 'Service indisponible.' }, { status: 503 });
  const { user, supabase } = await createClient();
  if (!user) return NextResponse.json({ error: 'Connexion requise.' }, { status: 401 });
  const raw = await request.text();
  if (raw.length > 2048) return NextResponse.json({ error: 'Requête trop volumineuse.' }, { status: 413 });
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'Requête illisible.' }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success)
    return NextResponse.json({ error: 'Choisissez une cérémonie et une invitation.' }, { status: 400 });
  const b = parsed.data;
  const { data, error } = await supabase.rpc('sync_own_guest_plan', {
    p_version: b.version,
    p_ceremony: b.ceremony,
    p_event: b.eventId,
    p_confirm: b.confirmed,
    p_expected: b.previewSignature ?? null,
  });
  if (error) {
    const message =
      error.code === 'PGRST202' || error.code === '42883'
        ? 'La synchronisation nécessite la migration 032. Aucun invité transféré.'
        : error.message === 'sync_preview_changed'
          ? 'La destination a changé. Vérifiez à nouveau l’aperçu avant de confirmer.'
          : error.message === 'order_not_authorized'
            ? 'Cette invitation ne vous appartient pas, est bloquée ou n’a pas été débloquée par l’équipe.'
            : planningAdminErrors[error.message] ||
              'Synchronisation non effectuée. Réessayez après vérification.';
    return NextResponse.json(
      { error: message },
      { status: error.code === '42501' ? 403 : error.code === '40001' ? 409 : 400 },
    );
  }
  return NextResponse.json({ result: data }, { headers });
}
