import 'server-only';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { after } from 'next/server';
import { isIP } from 'node:net';
import { normalizePhoneAndHash, sendMetaEvent, type MetaEventPayload } from './capi';
import { isMetaCommercialPath } from './web';

export const META_CONSENT_COOKIE = 'eventia_meta_consent';

type ConsentStatus = 'unknown' | 'granted' | 'denied';
type OutboxEvent = {
  event_id: string;
  payload: MetaEventPayload;
  lease_id: string;
  attempts: number;
};

let cachedClient: { url: string; key: string; client: SupabaseClient } | undefined;

export function getMetaServiceClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !/^https?:\/\//.test(url) || !key) return null;
  if (!cachedClient || cachedClient.url !== url || cachedClient.key !== key) {
    cachedClient = {
      url,
      key,
      client: createClient(url, key, {
        auth: { autoRefreshToken: false, persistSession: false },
      }),
    };
  }
  return cachedClient.client;
}

export function isMetaEnabled(): boolean {
  return /^\d{5,20}$/.test(process.env.META_PIXEL_ID?.trim() ?? '')
    && Boolean(process.env.META_ACCESS_TOKEN?.trim())
    && Boolean(getMetaServiceClient());
}

export function metaSourceUrl(request: Request, path: string): string {
  if (!path.startsWith('/') || path.startsWith('//') || !isMetaCommercialPath(path)) {
    throw new Error('Invalid Meta source path.');
  }
  const configuredOrigin = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const origin = new URL(configuredOrigin || request.url).origin;
  return new URL(path, origin).toString();
}

export function getMetaConsentId(request: Request): string | undefined {
  const cookies = request.headers.get('cookie')?.split(';') ?? [];
  const value = cookies
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(`${META_CONSENT_COOKIE}=`))
    ?.slice(META_CONSENT_COOKIE.length + 1);
  return value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
    ? value
    : undefined;
}

export async function getMetaConsentStatus(consentId?: string): Promise<ConsentStatus> {
  if (!consentId) return 'unknown';
  const client = getMetaServiceClient();
  if (!client) return 'unknown';
  const { data, error } = await client
    .from('meta_consents')
    .select('revoked_at, expires_at')
    .eq('id', consentId)
    .maybeSingle();
  if (error) throw new Error('Unable to read Meta consent.');
  if (!data) return 'unknown';
  if (data.revoked_at) return 'denied';
  return Date.parse(data.expires_at) > Date.now() ? 'granted' : 'unknown';
}

export async function createMetaConsent(): Promise<string> {
  const client = getMetaServiceClient();
  if (!client) throw new Error('Meta consent storage is unavailable.');
  const { data, error } = await client.from('meta_consents').insert({}).select('id').single();
  if (error || !data?.id) throw new Error('Unable to save Meta consent.');
  return data.id;
}

export async function revokeMetaConsent(consentId: string): Promise<boolean> {
  const client = getMetaServiceClient();
  if (!client) throw new Error('Meta consent storage is unavailable.');
  const { data, error } = await client.rpc('revoke_meta_consent', { p_consent_id: consentId });
  if (error) throw new Error('Unable to revoke Meta consent.');
  return data === true;
}

export function metaUserFromRequest(request: Request, rawPhone?: string) {
  const cookie = (name: string) => {
    const pair = request.headers.get('cookie')?.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${name}=`));
    return pair?.slice(name.length + 1);
  };
  const userAgent = request.headers.get('user-agent')?.trim().slice(0, 1024);
  const ip = request.headers.get('x-real-ip')?.trim();
  const user: MetaEventPayload['user'] = {
    ...(userAgent && !/[\r\n]/.test(userAgent) ? { userAgent } : {}),
    ...(ip && isIP(ip) ? { ip } : {}),
    ...(cookie('_fbp') ? { fbp: cookie('_fbp') } : {}),
    ...(cookie('_fbc') ? { fbc: cookie('_fbc') } : {}),
    ...(rawPhone ? { phoneHash: normalizePhoneAndHash(rawPhone) } : {}),
  };
  if (!user.phoneHash) delete user.phoneHash;
  return user;
}

export async function enqueueMetaWebEvent(consentId: string, payload: Record<string, unknown>): Promise<boolean> {
  const client = getMetaServiceClient();
  if (!client) throw new Error('Meta event storage is unavailable.');
  const { data, error } = await client.rpc('enqueue_meta_web_event', {
    p_consent_id: consentId,
    p_payload: payload,
  });
  if (error) throw new Error('Unable to queue Meta event.');
  return data === true;
}

export async function dispatchMetaEvents(eventIds?: string[]) {
  const client = getMetaServiceClient();
  if (!client) throw new Error('Meta event storage is unavailable.');
  const totals = { claimed: 0, sent: 0, retried: 0, rejected: 0 };

  for (let batch = 0; batch < 4; batch++) {
    const { data, error } = await client.rpc('claim_meta_events', {
      p_limit: 25,
      p_event_ids: eventIds ?? null,
    });
    if (error) throw new Error('Unable to claim Meta events.');
    const events = (data ?? []) as OutboxEvent[];
    totals.claimed += events.length;
    for (const event of events) {
      const result = await sendMetaEvent(event.payload);
      const outcome = result.status === 'sent'
        ? 'sent'
        : result.status === 'rejected' ? 'rejected' : 'retry';
      const { data: completed, error: completionError } = await client.rpc('complete_meta_event', {
        p_event_id: event.event_id,
        p_lease_id: event.lease_id,
        p_outcome: outcome,
      });
      if (completionError || completed !== true) throw new Error('Unable to complete Meta event delivery.');
      if (outcome === 'sent') totals.sent++;
      else if (outcome === 'retry') totals.retried++;
      else totals.rejected++;
    }
    if (events.length < 25 || eventIds) break;
  }
  return totals;
}

export function scheduleMetaDelivery(eventIds?: string[]) {
  try {
    after(async () => {
      try {
        await dispatchMetaEvents(eventIds);
      } catch (error) {
        console.error('Deferred Meta event delivery failed.', error);
      }
    });
  } catch (error) {
    console.error('Meta event delivery could not be scheduled.', error);
  }
}
