import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { isSupabaseReady } from '@/config/supabase';
import { acquisitionMutationOriginResponse } from '@/lib/acquisition/server';
import { planningSetupMissing, planningSetupMessage } from '@/lib/guest-planning/availability';
import { guestPlanSchema } from '@/lib/guest-planning/model';

const payload = z
  .object({
    document: guestPlanSchema,
    expectedVersion: z.number().int().min(0),
    requestKey: z.string().uuid().optional(),
  })
  .strict();
const headers = { 'Cache-Control': 'private, no-store' };

export async function GET() {
  if (!isSupabaseReady())
    return NextResponse.json(
      { error: planningSetupMessage, code: 'planning_setup_required' },
      { status: 503 },
    );
  const { supabase, user } = await createClient();
  if (!user)
    return NextResponse.json({ error: 'Connectez-vous pour retrouver votre liste.' }, { status: 401 });
  const { data, error } = await supabase
    .from('guest_plans')
    .select('document, version, request_id')
    .eq('owner_id', user.id)
    .maybeSingle();
  if (error)
    return NextResponse.json(
      {
        error: planningSetupMissing(error)
          ? planningSetupMessage
          : 'Nous n’avons pas pu ouvrir votre liste enregistrée. Réessayez pour la retrouver.',
        code: planningSetupMissing(error) ? 'planning_setup_required' : 'planning_load_failed',
      },
      { status: 503 },
    );
  return NextResponse.json({ plan: data }, { headers });
}

export async function PUT(request: Request) {
  const origin = acquisitionMutationOriginResponse(request);
  if (origin) return origin;
  if (!isSupabaseReady())
    return NextResponse.json(
      { error: planningSetupMessage, code: 'planning_setup_required' },
      { status: 503 },
    );
  const { supabase, user } = await createClient();
  if (!user)
    return NextResponse.json({ error: 'Connectez-vous pour enregistrer votre liste.' }, { status: 401 });
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > 1024 * 1024)
    return NextResponse.json({ error: 'La liste dépasse la taille autorisée.' }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'Liste illisible.' }, { status: 400 });
  }
  const parsed = payload.safeParse(body);
  if (!parsed.success)
    return NextResponse.json(
      { error: 'Vérifiez les invités, les dates et les affectations (1 000 fiches maximum).' },
      { status: 400 },
    );
  const { data, error } = await supabase.rpc('save_guest_plan', {
    p_document: parsed.data.document,
    p_expected_version: parsed.data.expectedVersion,
    p_request_key: parsed.data.requestKey ?? null,
  });
  if (planningSetupMissing(error))
    return NextResponse.json(
      { error: planningSetupMessage, code: 'planning_setup_required' },
      { status: 503 },
    );
  if (error?.code === '40001')
    return NextResponse.json(
      { error: 'La liste a changé dans une autre fenêtre. Exportez vos modifications avant de recharger.' },
      { status: 409 },
    );
  if (error?.code === '42501')
    return NextResponse.json(
      {
        error:
          'Le lien avec la demande a expiré ou appartient déjà à un compte. Vous pouvez enregistrer une liste indépendante.',
      },
      { status: 403 },
    );
  if (error)
    return NextResponse.json(
      { error: 'La liste n’a pas été enregistrée. Gardez cette page ouverte et réessayez.' },
      { status: 503 },
    );
  const saved = Array.isArray(data) ? data[0] : data;
  if (!saved) return NextResponse.json({ error: 'Sauvegarde non confirmée. Réessayez.' }, { status: 503 });
  return NextResponse.json(
    { plan: { document: saved.document, version: saved.version, request_id: saved.request_id } },
    { headers },
  );
}
