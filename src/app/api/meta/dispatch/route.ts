import { NextResponse } from 'next/server';
import { dispatchMetaEvents } from '@/lib/meta/server';

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: 'Traitement périodique non configuré.' }, { status: 503 });
  if (request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Authentification requise.' }, { status: 401 });
  }
  try {
    return NextResponse.json(await dispatchMetaEvents(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Meta event dispatch failed.', error);
    return NextResponse.json({ error: 'Traitement des événements indisponible.' }, { status: 503 });
  }
}
