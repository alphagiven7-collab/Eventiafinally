import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  createMetaConsent,
  getMetaConsentId,
  getMetaConsentStatus,
  isMetaEnabled,
  META_CONSENT_COOKIE,
  revokeMetaConsent,
} from '@/lib/meta/server';

const CONSENT_MAX_AGE = 180 * 24 * 60 * 60;
const bodySchema = z.object({ granted: z.boolean() }).strict();

function sameOrigin(request: Request) {
  const origin = request.headers.get('origin');
  if (!origin) return request.headers.get('sec-fetch-site') !== 'cross-site';
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

function response(status: 'unknown' | 'granted' | 'denied', enabled: boolean, cookie?: string) {
  return NextResponse.json({ status, enabled }, {
    headers: {
      'Cache-Control': 'no-store',
      ...(cookie ? { 'Set-Cookie': cookie } : {}),
    },
  });
}

function consentCookie(request: Request, value?: string) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${META_CONSENT_COOKIE}=${value ?? ''}; Path=/; Max-Age=${value ? CONSENT_MAX_AGE : 0}; HttpOnly; SameSite=Lax${secure}`;
}

export async function GET(request: Request) {
  if (!isMetaEnabled()) return response('unknown', false);
  try {
    return response(await getMetaConsentStatus(getMetaConsentId(request)), true);
  } catch {
    return NextResponse.json({ error: 'Le choix de confidentialité est momentanément indisponible.' }, {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    });
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: 'Origine non autorisée.' }, { status: 403 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Choix de confidentialité illisible.' }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Choix de confidentialité invalide.' }, { status: 400 });

  const consentId = getMetaConsentId(request);
  if (!parsed.data.granted) {
    try {
      if (consentId) await revokeMetaConsent(consentId);
      return response('denied', isMetaEnabled(), consentCookie(request));
    } catch {
      return NextResponse.json({ error: 'Le retrait de votre choix n’a pas pu être enregistré. Réessayez.' }, {
        status: 503,
        headers: { 'Cache-Control': 'no-store' },
      });
    }
  }
  if (!isMetaEnabled()) {
    return NextResponse.json({ error: 'La mesure publicitaire est momentanément indisponible.' }, { status: 503 });
  }
  try {
    if (consentId && await getMetaConsentStatus(consentId) === 'granted') {
      return response('granted', true);
    }
    const nextConsentId = await createMetaConsent();
    return response('granted', true, consentCookie(request, nextConsentId));
  } catch {
    return NextResponse.json({ error: 'Votre choix n’a pas pu être enregistré. Réessayez.' }, {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    });
  }
}
