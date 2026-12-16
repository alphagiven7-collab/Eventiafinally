import { NextResponse } from 'next/server';
import { requireAcquisitionAdmin } from '@/lib/acquisition/server';
export async function GET() {
  const { supabase, response } = await requireAcquisitionAdmin();
  if (response) return response;
  if (!supabase) return NextResponse.json({ available: false });
  const { count, error } = await supabase
    .from('celebrated_events')
    .select('event_id', { count: 'exact', head: true });
  return NextResponse.json(
    { available: !error, celebrated: count ?? 0 },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
