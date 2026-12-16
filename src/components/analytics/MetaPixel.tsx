'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
  clearMetaCookies,
  configureMetaPixel,
  hasGlobalPrivacyControl,
  hasLocalMetaOptOut,
  hasPendingMetaRevocation,
  isMetaConsentStorageEvent,
  notifyMetaConsentChanged,
  setMetaConsent,
  setMetaRevocationPending,
  trackMetaContact,
  trackMetaNavigation,
  writeMetaOptOut,
} from '@/lib/analytics/pixel';
import { TEAM_WHATSAPP_URL } from '@/constants/contact';
import { isMetaCommercialPath } from '@/lib/meta/web';

type ConsentStatus = 'unknown' | 'granted' | 'denied';
type ConsentResponse = { status: ConsentStatus; enabled?: boolean };

async function readConsent(granted?: boolean): Promise<ConsentResponse> {
  const response = await fetch(
    '/api/meta/consent',
    granted === undefined
      ? { cache: 'no-store' }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ granted }),
        },
  );
  if (!response.ok) throw new Error('Consentement indisponible');
  const data = (await response.json()) as ConsentResponse;
  if (!['unknown', 'granted', 'denied'].includes(data.status)) throw new Error('Réponse inattendue');
  return data;
}

function isTeamWhatsAppLink(link: HTMLAnchorElement) {
  try {
    const expected = new URL(TEAM_WHATSAPP_URL);
    const target = new URL(link.href);
    return target.origin === expected.origin && target.pathname === expected.pathname;
  } catch {
    return false;
  }
}

export default function MetaPixel({ pixelId }: { pixelId: string }) {
  const pathname = usePathname();
  const eligible = /^\d{5,20}$/.test(pixelId) && isMetaCommercialPath(pathname);
  const [status, setStatus] = useState<ConsentStatus>('unknown');
  const [enabled, setEnabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [gpc, setGpc] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const revision = useRef(0);
  const mutating = useRef(false);
  const details = useRef<HTMLDetailsElement>(null);

  const applyConsent = useCallback((data: ConsentResponse) => {
    const gpc = hasGlobalPrivacyControl();
    const denied = gpc || hasLocalMetaOptOut();
    const status = denied ? 'denied' : data.status;
    setGpc(gpc);
    setEnabled(data.enabled !== false);
    setError(false);
    setStatus(status);
    setMetaConsent(data.enabled !== false && status === 'granted');
    if (status === 'denied') clearMetaCookies();
    trackMetaNavigation(window.location.pathname);
  }, []);

  useEffect(() => {
    configureMetaPixel(pixelId);
    // Run on every route, including private pages, so previously enabled SDK tracking is revoked.
    trackMetaNavigation(pathname);
  }, [pathname, pixelId, status, enabled]);

  useEffect(() => {
    if (!eligible) {
      setMetaConsent(false);
      return;
    }
    let active = true;
    let retriedRevocation = false;
    const refresh = async () => {
      if (mutating.current) return;
      const request = ++revision.current;
      try {
        if (hasGlobalPrivacyControl() && !hasLocalMetaOptOut()) {
          writeMetaOptOut(true);
          setMetaRevocationPending(true);
        }
        const retry = !retriedRevocation && hasPendingMetaRevocation();
        if (retry) retriedRevocation = true;
        const data = await readConsent(retry ? false : undefined);
        if (active && request === revision.current) {
          if (retry && data.status === 'denied') setMetaRevocationPending(false);
          applyConsent(data);
        }
      } catch {
        if (active && request === revision.current) {
          setMetaConsent(false);
          setStatus(hasLocalMetaOptOut() || hasGlobalPrivacyControl() ? 'denied' : 'unknown');
          setGpc(hasGlobalPrivacyControl());
          setEnabled(true);
        }
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (!isMetaConsentStorageEvent(event)) return;
      setMetaConsent(false);
      void refresh();
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (hasGlobalPrivacyControl() || hasLocalMetaOptOut()) setMetaConsent(false);
      void refresh();
    };
    void refresh();
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
      setMetaConsent(false);
    };
  }, [applyConsent, eligible]);

  useEffect(() => {
    if (!eligible) return;
    const onClick = (event: MouseEvent) => {
      if (!event.isTrusted || event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (target instanceof HTMLAnchorElement && isTeamWhatsAppLink(target)) trackMetaContact();
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [eligible]);

  const chooseConsent = async (granted: boolean) => {
    if (mutating.current || (granted && hasGlobalPrivacyControl())) return;
    mutating.current = true;
    const request = ++revision.current;
    setSaving(true);
    setError(false);
    setDismissed(true);
    setShowDetails(false);
    if (details.current) details.current.open = false;
    if (!granted) {
      writeMetaOptOut(true);
      setMetaRevocationPending(true);
      setStatus('denied');
      notifyMetaConsentChanged();
    }
    try {
      const data = await readConsent(granted);
      if (request !== revision.current) return;
      if (granted && data.status === 'granted' && data.enabled !== false && !hasGlobalPrivacyControl()) {
        writeMetaOptOut(false);
        setMetaRevocationPending(false);
      } else if (!granted && data.status === 'denied') {
        setMetaRevocationPending(false);
      }
      applyConsent(data);
      notifyMetaConsentChanged();
      if (details.current) details.current.open = false;
    } catch {
      if (request === revision.current) {
        setMetaConsent(false);
        setError(true);
      }
    } finally {
      mutating.current = false;
      setSaving(false);
    }
  };

  if (!eligible || !enabled) return null;

  const buttonClass =
    'min-h-10 rounded-lg border border-violet-200 px-3 py-1.5 text-xs font-semibold text-violet-950 hover:bg-violet-50 focus-visible:outline-2 focus-visible:outline-violet-500 disabled:opacity-50 dark:border-violet-800 dark:text-violet-100 dark:hover:bg-violet-950';
  const showConsentBanner = !gpc && !dismissed && status === 'unknown';
  const disclosure =
    'Si vous l’autorisez, Eventia envoie à Meta la page consultée, votre adresse IP, des informations sur votre navigateur et, s’ils existent, les cookies Meta. Pour mesurer une demande ou un paiement, votre numéro peut être transmis sous forme hachée. Le hachage le rend moins directement lisible, mais pas anonyme. Vos réponses détaillées au formulaire ne sont pas envoyées.';

  return (
    <>
      {showConsentBanner && (
        <aside
          aria-label="Choix de mesure publicitaire"
          className="fixed inset-x-3 bottom-24 z-50 mx-auto max-w-xl rounded-xl border border-gray-200 bg-white p-3 text-gray-800 shadow-lg sm:inset-x-5 sm:p-4 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
        >
          <p className="text-sm font-semibold">Aidez-nous à mesurer nos publicités.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={buttonClass}
              disabled={saving}
              onClick={() => void chooseConsent(true)}
            >
              Accepter la mesure
            </button>
            <button
              type="button"
              className={buttonClass}
              disabled={saving}
              onClick={() => void chooseConsent(false)}
            >
              Continuer sans accepter
            </button>
            <button
              type="button"
              className="min-h-10 rounded-lg px-3 py-1.5 text-xs font-semibold text-violet-700 underline underline-offset-2 hover:text-violet-900 focus-visible:outline-2 focus-visible:outline-violet-500 dark:text-violet-300 dark:hover:text-violet-100"
              aria-expanded={showDetails}
              onClick={() => setShowDetails((current) => !current)}
            >
              Détails
            </button>
          </div>
          {showDetails && (
            <p className="mt-3 text-xs leading-relaxed text-gray-600 dark:text-gray-300">{disclosure}</p>
          )}
          {error && (
            <p role="alert" className="mt-2 text-xs text-red-700 dark:text-red-300">
              Le choix n’a pas pu être confirmé. Réessayez dans un instant.
            </p>
          )}
        </aside>
      )}
      {!showConsentBanner && (
        <details
          ref={details}
          className="mx-auto my-3 w-fit max-w-full rounded-lg border border-gray-200 bg-white text-gray-800 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
        >
          <summary className="cursor-pointer rounded-xl px-3 py-2 text-xs font-medium focus-visible:outline-2 focus-visible:outline-violet-500">
            Mes choix de mesure publicitaire
          </summary>
          <div className="max-w-[22rem] space-y-3 border-t border-gray-200 p-3 text-xs leading-relaxed dark:border-gray-700">
            {gpc ? (
              <p>
                La mesure publicitaire est désactivée selon le signal de confidentialité de votre navigateur.
              </p>
            ) : (
              <>
                <p>{disclosure}</p>
                {error && (
                  <p role="alert">
                    Choix non enregistré. La mesure reste désactivée ; vous pouvez réessayer ici.
                  </p>
                )}
                <p role="status">
                  {saving
                    ? 'Enregistrement du choix…'
                    : error
                      ? 'Mesure désactivée sur cet appareil.'
                      : status === 'granted'
                        ? 'Mesure activée. Vous pouvez retirer votre accord ici.'
                        : 'Mesure refusée.'}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={saving}
                    onClick={() => void chooseConsent(true)}
                  >
                    Autoriser la mesure
                  </button>
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={saving}
                    onClick={() => void chooseConsent(false)}
                  >
                    Refuser
                  </button>
                </div>
              </>
            )}
          </div>
        </details>
      )}
    </>
  );
}
