import { isMetaCommercialPath } from '../meta/web';

type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  push?: Fbq;
  queue?: unknown[][];
  loaded?: boolean;
  version?: string;
  disablePushState?: boolean;
};

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

type WebEvent = 'PageView' | 'ViewContent' | 'Contact';
type WebEventPayload = { eventName: WebEvent; eventId: string; path: string };

const consentChangeKey = 'eventia:meta:preferences-change';
const optOutStorageKey = 'eventia:meta:opt-out';
const revocationPendingKey = 'eventia:meta:revocation-pending';
const optOutCookie = 'eventia_meta_optout';
const navigationKey = 'eventia:meta:last-navigation';
const navigationRefreshWindow = 30 * 60 * 1000;
const contactClickWindow = 1500;

let pixelId = '';
let consentGranted = false;
let consentRevision = 0;
let initialized = false;
let scriptReady: Promise<boolean> | undefined;
let scriptLoaded = false;
let pixelGranted = false;
let localOptOut = false;
let revocationPending = false;
let currentPath: string | undefined;
let navigationTracked = false;
let lastContactAt = 0;
const trackedEvents = new Set<string>();

export function configureMetaPixel(id: string) {
  pixelId = /^\d{5,20}$/.test(id) ? id : '';
}

export function hasGlobalPrivacyControl() {
  return typeof navigator !== 'undefined' && (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
}

export function hasLocalMetaOptOut() {
  if (typeof document === 'undefined') return false;
  if (localOptOut) return true;
  try {
    if (document.cookie.split(';').some((cookie) => cookie.trim() === `${optOutCookie}=1`)) return true;
  } catch {
    return true;
  }
  try {
    return window.localStorage.getItem(optOutStorageKey) === '1';
  } catch {
    return false;
  }
}

export function writeMetaOptOut(denied: boolean) {
  if (typeof window === 'undefined') return;
  let sharedOptOut = false;
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  try {
    document.cookie = `${optOutCookie}=${denied ? '1' : ''}; Path=/; Max-Age=${denied ? 180 * 24 * 60 * 60 : 0}; SameSite=Lax${secure}`;
    sharedOptOut = document.cookie.split(';').some((cookie) => cookie.trim() === `${optOutCookie}=1`);
  } catch {
    // The pending denial can still be processed by the consent endpoint.
  }
  try {
    if (denied) window.localStorage.setItem(optOutStorageKey, '1');
    else window.localStorage.removeItem(optOutStorageKey);
    sharedOptOut ||= window.localStorage.getItem(optOutStorageKey) === '1';
  } catch {
    // The cookie and the in-document preference still apply.
  }
  localOptOut = denied && !sharedOptOut;
  if (denied) {
    setMetaConsent(false);
    clearMetaCookies();
  }
}

export function setMetaRevocationPending(pending: boolean) {
  revocationPending = pending;
  try {
    if (pending) window.localStorage.setItem(revocationPendingKey, '1');
    else window.localStorage.removeItem(revocationPendingKey);
  } catch {
    // Retry only from the current document when storage is blocked.
  }
}

export function hasPendingMetaRevocation() {
  try {
    return window.localStorage.getItem(revocationPendingKey) === '1';
  } catch {
    return revocationPending;
  }
}

export function clearMetaCookies() {
  if (typeof window === 'undefined') return;
  const hostLabels = window.location.hostname.split('.');
  try {
    for (const name of ['_fbp', '_fbc']) {
      const remove = `${name}=; Path=/; Max-Age=0`;
      document.cookie = remove;
      // The SDK can use a parent domain cookie instead of a host-only cookie.
      for (let index = 0; index < hostLabels.length - 1; index++) {
        document.cookie = `${remove}; Domain=${hostLabels.slice(index).join('.')}`;
      }
    }
  } catch {
    // Blocking cookie writes does not prevent tracking from being disabled.
  }
}

export function notifyMetaConsentChanged() {
  try {
    window.localStorage.setItem(consentChangeKey, `${Date.now()}:${Math.random()}`);
  } catch {
    // The browser can disable localStorage. Current-tab consent still applies.
  }
}

export function isMetaConsentStorageEvent(event: StorageEvent) {
  return event.key === consentChangeKey;
}

function canTrack(path = typeof window === 'undefined' ? '' : window.location.pathname) {
  return Boolean(pixelId && consentGranted && !hasGlobalPrivacyControl() && !hasLocalMetaOptOut() && isMetaCommercialPath(path));
}

function safeClickParameters(url: URL) {
  const parameters = [...url.searchParams];
  return !url.username && !url.password && !url.hash && (parameters.length === 0
    || (parameters.length === 1 && parameters[0][0] === 'fbclid' && /^[A-Za-z0-9_-]{5,256}$/.test(parameters[0][1])));
}

/** The Pixel SDK reads the document URL and referrer. Restrict these before loading or using it. */
function sdkCanReadDocument() {
  const url = new URL(window.location.href);
  if (!safeClickParameters(url)) return false;
  if (!document.referrer) return true;
  try {
    const referrer = new URL(document.referrer);
    if (referrer.origin === url.origin) return isMetaCommercialPath(referrer.pathname) && safeClickParameters(referrer);
    return (referrer.protocol === 'https:' || referrer.protocol === 'http:')
      && referrer.pathname === '/' && !referrer.search && !referrer.hash;
  } catch {
    return false;
  }
}

function syncPixelConsent() {
  if (typeof window === 'undefined') return false;
  const shouldGrant = canTrack() && sdkCanReadDocument();
  if (!shouldGrant) {
    if (pixelGranted) window.fbq?.('consent', 'revoke');
    pixelGranted = false;
    return false;
  }
  if (!initialized) {
    if (!window.fbq) {
      const fbq: Fbq = (...args) => {
        if (fbq.callMethod) fbq.callMethod(...args);
        else fbq.queue?.push(args);
      };
      fbq.push = fbq;
      fbq.queue = [];
      fbq.loaded = true;
      fbq.version = '2.0';
      fbq.disablePushState = true;
      window.fbq = fbq;
      window._fbq = fbq;

      const script = document.createElement('script');
      script.async = true;
      script.src = 'https://connect.facebook.net/en_US/fbevents.js';
      script.referrerPolicy = 'origin';
      scriptReady = new Promise<boolean>((resolve) => {
        script.addEventListener('load', () => {
          scriptLoaded = true;
          if (hasLocalMetaOptOut() || hasGlobalPrivacyControl()) clearMetaCookies();
          resolve(true);
        }, { once: true });
        script.addEventListener('error', () => resolve(false), { once: true });
      });
      document.head.appendChild(script);
    }
    window.fbq.disablePushState = true;
    window.fbq('set', 'autoConfig', false, pixelId);
    window.fbq('init', pixelId);
    initialized = true;
  }
  if (!pixelGranted) window.fbq?.('consent', 'grant');
  pixelGranted = true;
  return true;
}

export function setMetaConsent(granted: boolean) {
  if (granted !== consentGranted) consentRevision++;
  consentGranted = granted;
  syncPixelConsent();
}

function pixelEvent(kind: 'track' | 'trackCustom', name: string, data: Record<string, unknown>, eventId?: string) {
  if (!syncPixelConsent()) return;
  const source = window.location.href;
  const revision = consentRevision;
  const send = () => {
    // A queued event must not read a later page's URL after a navigation.
    if (consentRevision !== revision || window.location.href !== source || !syncPixelConsent()) return;
    if (eventId) window.fbq?.(kind, name, data, { eventID: eventId });
    else window.fbq?.(kind, name, data);
  };
  if (scriptReady && !scriptLoaded && !window.fbq?.callMethod) {
    void scriptReady.then((loaded) => { if (loaded) send(); });
  } else {
    send();
  }
}

async function postWebEvent(event: WebEventPayload) {
  const body = JSON.stringify(event);
  const revision = consentRevision;
  const send = () => fetch('/api/meta/events', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true,
  });
  try {
    const response = await send();
    if (response.status < 500) return;
  } catch {
    // Retry the same event ID once if the first request did not reach the collector.
  }
  window.setTimeout(() => {
    if (consentRevision === revision && window.location.pathname === event.path && canTrack()) void send().catch(() => undefined);
  }, 500);
}

function emitWebEvent(eventName: WebEvent, path: string) {
  if (!canTrack(path)) return;
  const eventId = window.crypto?.randomUUID?.();
  if (!eventId) return;
  pixelEvent('track', eventName, {}, eventId);
  void postWebEvent({ eventName, eventId, path });
}

export function trackMetaNavigation(pathname: string) {
  // Never persist a private path.
  const path = isMetaCommercialPath(pathname) ? pathname : '';
  if (currentPath !== path) {
    if (currentPath !== undefined || !path) {
      try {
        window.sessionStorage.removeItem(navigationKey);
      } catch {
        // Deduplication also works for in-document navigation when storage is blocked.
      }
    }
    currentPath = path;
    navigationTracked = false;
    lastContactAt = 0;
  }
  syncPixelConsent();
  if (!path || window.location.pathname !== path || !canTrack(path) || navigationTracked) return;
  navigationTracked = true;
  try {
    const previous = JSON.parse(window.sessionStorage.getItem(navigationKey) ?? 'null') as { path?: string; at?: number } | null;
    if (previous?.path === path && typeof previous.at === 'number' && Date.now() - previous.at < navigationRefreshWindow) return;
    window.sessionStorage.setItem(navigationKey, JSON.stringify({ path, at: Date.now() }));
  } catch {
    // Keep the in-document guard when storage is blocked.
  }
  emitWebEvent('PageView', path);
  if (path === '/pricing') emitWebEvent('ViewContent', path);
}

export function trackMetaContact() {
  if (typeof window === 'undefined' || !canTrack()) return;
  const now = Date.now();
  if (now - lastContactAt < contactClickWindow) return;
  lastContactAt = now;
  emitWebEvent('Contact', window.location.pathname);
}

function markTrackedOnce(key: string) {
  if (trackedEvents.has(key)) return false;
  trackedEvents.add(key);
  const storageKey = `eventia:meta:tracked:${key}`;
  try {
    if (window.sessionStorage.getItem(storageKey)) return false;
    window.sessionStorage.setItem(storageKey, '1');
  } catch {
    // In-memory deduplication remains available without storage.
  }
  return true;
}

export function trackSavedMetaLead(eventId: string) {
  if (typeof window === 'undefined' || window.location.pathname !== '/demande') return;
  if (!/^[A-Za-z0-9_:.-]{1,100}$/.test(eventId) || !syncPixelConsent() || !markTrackedOnce(`lead:${eventId}`)) return;
  pixelEvent('track', 'Lead', {}, eventId);
}

/** Existing unverified Lead/Purchase callers cannot produce conversions. */
export function trackPixel(name: string, params?: Record<string, unknown>) {
  if (name !== 'CompleteRegistration' || typeof window === 'undefined' || window.location.pathname !== '/demande') return;
  pixelEvent('track', name, { content_name: 'acquisition_demande', ...(params?.skipped === true ? { skipped: true } : {}) });
}

export function trackPixelCustom(name: string, params?: Record<string, unknown>) {
  if (!/^Etape[1-6]$/.test(name) || typeof window === 'undefined' || window.location.pathname !== '/demande' || !syncPixelConsent()) return;
  pixelEvent('trackCustom', name, params?.skipped === true ? { skipped: true } : {});
}

export function trackPixelOnce(key: string, send: () => void) {
  if (!canTrack() || !markTrackedOnce(key)) return;
  send();
}
