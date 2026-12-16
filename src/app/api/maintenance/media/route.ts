import { NextResponse } from 'next/server';
import { runMediaRetention } from '@/lib/events/retention';
export const maxDuration = 60;
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: 'Traitement non configuré.' }, { status: 503 });
  if (request.headers.get('authorization') !== `Bearer ${secret}`)
    return NextResponse.json({ error: 'Authentification requise.' }, { status: 401 });
  if (process.env.VERCEL_ENV !== 'production')
    return NextResponse.json({ enabled: false, reason: 'production_only' });
  try {
    return NextResponse.json(await runMediaRetention(), { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json(
      { error: 'Nettoyage interrompu. Les éléments restants seront réessayés.' },
      { status: 503 },
    );
  }
}
