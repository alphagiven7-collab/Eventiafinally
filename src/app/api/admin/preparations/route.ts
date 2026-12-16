import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAcquisitionAdmin } from '@/lib/acquisition/server';
const schema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  filter: z
    .enum([
      'all',
      'start_list',
      'organize_list',
      'accompany',
      'prepare',
      'clarify',
      'overdue',
      'unknown_dates',
      'help',
    ])
    .default('all'),
  search: z.string().trim().max(100).default(''),
});
export async function GET(request: Request) {
  const { supabase, response } = await requireAcquisitionAdmin();
  if (response) return response;
  if (!supabase) return NextResponse.json({ error: 'Service indisponible.' }, { status: 503 });
  const parsed = schema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: 'Filtres invalides.' }, { status: 400 });
  const { data, error } = await supabase.rpc('admin_guest_preparations', {
    p_page: parsed.data.page,
    p_filter: parsed.data.filter,
    p_search: parsed.data.search,
  });
  if (error)
    return NextResponse.json(
      { error: 'Impossible de charger les préparations. Les migrations 029 et 030 doivent être appliquées.' },
      { status: 503 },
    );
  return NextResponse.json(data, { headers: { 'Cache-Control': 'private, no-store' } });
}
