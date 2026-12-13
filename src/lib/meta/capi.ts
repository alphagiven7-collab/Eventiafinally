import 'server-only';

import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { normalizeAcquisitionPhone } from '../acquisition/phone';

const eventNames = ['PageView', 'ViewContent', 'Contact', 'Lead', 'Purchase', 'QualifiedLead', 'PrototypeAccepted', 'DepositPaid'] as const;
const actionSources = ['website', 'phone_call', 'chat', 'email', 'physical_store', 'system_generated', 'other'] as const;

export type MetaEventName = typeof eventNames[number];
export type MetaActionSource = typeof actionSources[number];

export type MetaEventPayload = {
  eventName: MetaEventName;
  eventId: string;
  eventTime: number;
  actionSource: MetaActionSource;
  sourceUrl?: string;
  data?: { value?: number; currency?: string; content_name?: string };
  user: {
    fbp?: string;
    fbc?: string;
    ip?: string;
    userAgent?: string;
    phoneHash?: string;
    emailHash?: string;
  };
};

type MetaResponse = { events_received?: number; error?: { code?: number; is_transient?: boolean } };

export type MetaSendResult = {
  status: 'sent' | 'disabled' | 'retry' | 'rejected';
  reason?: string;
};

type MetaSendOptions = { fetch?: typeof globalThis.fetch; timeoutMs?: number };

export const META_GRAPH_VERSION = 'v25.0';
const DEFAULT_TIMEOUT_MS = 4_000;
const transientGraphCodes = new Set([1, 2, 4, 17, 32, 613]);

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function normalizePhoneAndHash(raw: string | undefined): string | undefined {
  if (!raw || !/^\+?[\d\s().-]+$/.test(raw.trim())) return undefined;
  const normalized = normalizeAcquisitionPhone(raw);
  return normalized ? sha256(normalized.replace(/\D/g, '')) : undefined;
}

export function normalizeEmailAndHash(raw: string | undefined): string | undefined {
  const normalized = raw?.trim().toLowerCase();
  if (!normalized || normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) return undefined;
  return sha256(normalized);
}

function websiteSourceUrl(raw: string | undefined): string | undefined {
  if (!raw || raw.length > 2_048) return undefined;
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return undefined;
    // Attribution is passed in fbc. Query strings and fragments can carry personal data.
    return `${url.origin}${url.pathname}`;
  } catch {
    return undefined;
  }
}

function userDataForMeta(user: MetaEventPayload['user'] | undefined) {
  if (!user) return {};
  const validCookie = (value?: string) => typeof value === 'string' && value.length <= 512 && /^fb\.\d+\.\d+\.[A-Za-z0-9._~-]+$/.test(value);
  const validHash = (value?: string) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
  const ip = typeof user.ip === 'string' ? user.ip.trim() : undefined;
  const userAgent = typeof user.userAgent === 'string' ? user.userAgent.trim() : undefined;
  return {
    ...(validCookie(user.fbp) && { fbp: user.fbp }),
    ...(validCookie(user.fbc) && { fbc: user.fbc }),
    ...(ip && isIP(ip) && { client_ip_address: ip }),
    ...(userAgent && userAgent.length <= 1_024 && !/[\r\n]/.test(userAgent) && { client_user_agent: userAgent }),
    ...(validHash(user.phoneHash) && { ph: [user.phoneHash] }),
    ...(validHash(user.emailHash) && { em: [user.emailHash] }),
  };
}

function customDataForMeta(data: MetaEventPayload['data']) {
  if (!data) return {};
  const { value, currency, content_name } = data;
  return {
    ...(typeof value === 'number' && Number.isFinite(value) && value > 0 && currency && /^[A-Z]{3}$/.test(currency) && { value, currency }),
    ...(typeof content_name === 'string' && content_name.length <= 100 && { content_name }),
  };
}

export async function sendMetaEvent(event: MetaEventPayload, options: MetaSendOptions = {}): Promise<MetaSendResult> {
  const pixelId = process.env.META_PIXEL_ID?.trim();
  const token = process.env.META_ACCESS_TOKEN?.trim();
  if (!pixelId || !/^\d{5,24}$/.test(pixelId) || !token) return { status: 'disabled', reason: 'configuration' };

  if (
    !eventNames.includes(event.eventName) || !actionSources.includes(event.actionSource)
    || typeof event.eventId !== 'string' || !/^[\w.:-]{1,180}$/.test(event.eventId)
    || !Number.isSafeInteger(event.eventTime) || event.eventTime <= 0
  ) return { status: 'rejected', reason: 'invalid_event' };

  const userData = userDataForMeta(event.user);
  if (!Object.keys(userData).length) return { status: 'rejected', reason: 'missing_user_data' };
  const sourceUrl = event.actionSource === 'website' ? websiteSourceUrl(event.sourceUrl) : undefined;
  if (event.actionSource === 'website' && (!sourceUrl || !userData.client_user_agent)) {
    return { status: 'rejected', reason: 'missing_web_context' };
  }
  const customData = customDataForMeta(event.data);
  if (event.eventName === 'Purchase' && !customData.value) return { status: 'rejected', reason: 'invalid_purchase' };

  // The CAPI endpoint documents multipart fields. Keep the credential out of the URL.
  const body = new FormData();
  body.set('access_token', token);
  body.set('data', JSON.stringify([{
    event_name: event.eventName,
    event_id: event.eventId,
    event_time: event.eventTime,
    action_source: event.actionSource,
    user_data: userData,
    ...(sourceUrl && { event_source_url: sourceUrl }),
    ...(Object.keys(customData).length > 0 && { custom_data: customData }),
  }]));
  const testEventCode = process.env.META_TEST_EVENT_CODE?.trim();
  if (testEventCode) body.set('test_event_code', testEventCode);
  const signal = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    const response = await (options.fetch ?? fetch)(`https://graph.facebook.com/${META_GRAPH_VERSION}/${pixelId}/events`, {
      method: 'POST',
      redirect: 'error',
      cache: 'no-store',
      signal,
      body,
    });
    const result = await response.json().catch(() => null) as MetaResponse | null;
    const error = result?.error;
    if (response.status === 408 || response.status === 429 || response.status >= 500
      || error?.is_transient === true || (error?.code && transientGraphCodes.has(error.code))) {
      return { status: 'retry', reason: 'meta_unavailable' };
    }
    if (!response.ok || error || result?.events_received === 0) return { status: 'rejected', reason: 'meta_rejected' };
    if (result?.events_received !== 1) return { status: 'retry', reason: signal.aborted ? 'timeout' : 'invalid_response' };
    return { status: 'sent' };
  } catch {
    return { status: 'retry', reason: signal.aborted ? 'timeout' : 'network' };
  }
}
