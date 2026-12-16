import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAcquisitionAdmin, acquisitionMutationOriginResponse } from '@/lib/acquisition/server';
const schema = z
  .object({
    kind: z.enum(['requests', 'preparations']),
    ids: z
      .array(z.string().uuid())
      .min(1)
      .max(100)
      .refine((a) => new Set(a).size === a.length),
    clients: z.boolean(),
    confirmed: z.boolean(),
    acknowledgement: z.string().optional(),
  })
  .strict();
export async function POST(request: Request) {
  const origin = acquisitionMutationOriginResponse(request);
  if (origin) return origin;
  const { supabase, response } = await requireAcquisitionAdmin();
  if (response) return response;
  if (!supabase) return NextResponse.json({ error: 'Service indisponible.' }, { status: 503 });
  const raw = await request.text();
  if (raw.length > 8192) return NextResponse.json({ error: 'Sélection trop volumineuse.' }, { status: 413 });
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'Requête illisible.' }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success || (parsed.data.confirmed && parsed.data.acknowledgement !== 'SUPPRIMER'))
    return NextResponse.json({ error: 'Vérifiez la sélection et la confirmation.' }, { status: 400 });
  const b = parsed.data;
  const { data, error } = await supabase.rpc('admin_delete_records', {
    p_kind: b.kind,
    p_ids: b.ids,
    p_clients: b.clients,
    p_confirm: b.confirmed,
  });
  if (error)
    return NextResponse.json(
      {
        error:
          error.code === '42501'
            ? 'Compte protégé ou accès refusé.'
            : error.code === '40001'
              ? 'La sélection a changé. Rechargez la liste.'
              : error.code === 'PGRST202' || error.code === '42883'
                ? 'La suppression nécessite la migration 031. Aucune donnée supprimée.'
                : 'Suppression non effectuée. Une dépendance ou une erreur de connexion a interrompu l’opération.',
      },
      { status: error.code === '42501' ? 403 : error.code === '40001' ? 409 : 503 },
    );
  return NextResponse.json(data, { headers: { 'Cache-Control': 'private, no-store' } });
}
