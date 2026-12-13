import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  enqueueMetaWebEvent,
  getMetaConsentId,
  isMetaEnabled,
  metaSourceUrl,
  metaUserFromRequest,
  scheduleMetaDelivery,
} from '@/lib/meta/server';
import { isMetaCommercialPath } from '@/lib/meta/web';

const bodySchema = z.object({
  eventName: z.enum(['PageView', 'ViewContent', 'Contact']),
  eventId: z.string().regex(/^[A-Za-z0-9:_-]{1,128}$/),
  path: z.string().min(1).max(256),
}).strict();
const maxBodyBytes = 4096;

function sameOrigin(request: Request) {
  const origin = request.headers.get('origin');
  if (request.headers.get('sec-fetch-site') === 'cross-site') return false;
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: 'Origine non autorisée.' }, { status: 403 });
  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > maxBodyBytes) return NextResponse.json({ error: 'Événement trop volumineux.' }, { status: 413 });
  if (!isMetaEnabled()) return NextResponse.json({ error: 'Mesure indisponible.' }, { status: 503 });

  const consentId = getMetaConsentId(request);
  if (!consentId) return NextResponse.json({ accepted: false }, { status: 202 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Événement illisible.' }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success || !parsed.data.path.startsWith('/') || parsed.data.path.startsWith('//')
    || !isMetaCommercialPath(parsed.data.path)) {
    return NextResponse.json({ error: 'Événement invalide.' }, { status: 400 });
  }

  const payload = {
    ...parsed.data,
    actionSource: 'website',
    sourceUrl: metaSourceUrl(request, parsed.data.path),
    user: metaUserFromRequest(request),
  };
  try {
    const accepted = await enqueueMetaWebEvent(consentId, payload);
    if (accepted) scheduleMetaDelivery([parsed.data.eventId]);
    return NextResponse.json({ accepted }, { status: 202, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Meta web event could not be queued.', error);
    return NextResponse.json({ error: 'Événement non enregistré.' }, { status: 503 });
  }
}
