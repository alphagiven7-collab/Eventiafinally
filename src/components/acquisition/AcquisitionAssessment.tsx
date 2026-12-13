'use client';

import { useId, useRef, useState } from 'react';
import { Check, ChevronDown, LoaderCircle } from 'lucide-react';
import { WhatsAppGlyph } from '@/components/landing/WhatsAppFloat';
import type { getAcquisitionAssessment } from '@/lib/acquisition/assessment';

export type AcquisitionAssessmentProps = {
  assessment: ReturnType<typeof getAcquisitionAssessment>;
  reference: string;
  estimate?: string;
  saving: boolean;
  planningInterest?: boolean;
  planningError?: string;
  onPlanningInterest: () => Promise<boolean>;
  whatsappUrl: string;
};

const actionClass = 'flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-center text-sm font-semibold leading-snug transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300';
const primaryActionClass = `${actionClass} bg-violet-600 text-white hover:bg-violet-500 disabled:opacity-60`;

export default function AcquisitionAssessment({
  assessment,
  reference,
  estimate,
  saving,
  planningInterest,
  planningError,
  onPlanningInterest,
  whatsappUrl,
}: AcquisitionAssessmentProps) {
  const headingId = useId();
  const sending = useRef(false);
  const [interestStatus, setInterestStatus] = useState<'idle' | 'saving' | 'error'>('idle');
  const showPlanningOffer = assessment.direction === 'planning' && planningInterest !== true;
  const savingInterest = interestStatus === 'saving';

  async function savePlanningInterest() {
    if (saving || sending.current || planningInterest === true) return;
    sending.current = true;
    setInterestStatus('saving');
    try {
      const saved = await onPlanningInterest();
      setInterestStatus(saved ? 'idle' : 'error');
    } catch {
      setInterestStatus('error');
    } finally {
      sending.current = false;
    }
  }

  return (
    <section aria-labelledby={headingId} className="space-y-5">
      <div>
        <h1 id={headingId} tabIndex={-1} className="text-2xl font-extrabold text-white outline-none sm:text-3xl">Votre bilan</h1>
        {assessment.context.length > 0 && (
          <p className="mt-1.5 text-sm text-gray-300">{assessment.context.join(' · ')}</p>
        )}
      </div>

      {(assessment.ready.length > 0 || assessment.open.length > 0) && (
        <dl className="space-y-2 text-sm leading-relaxed">
          {assessment.ready.length > 0 && (
            <div>
              <dt className="inline font-semibold text-white">Déjà prêt</dt>
              <dd className="ml-2 inline text-gray-300">{assessment.ready.join(' · ')}</dd>
            </div>
          )}
          {assessment.open.length > 0 && (
            <div>
              <dt className="inline font-semibold text-white">À préparer</dt>
              <dd className="ml-2 inline text-gray-300">{assessment.open.join(' · ')}</dd>
            </div>
          )}
        </dl>
      )}

      <div className="rounded-xl border border-violet-400/20 bg-violet-950/50 px-4 py-3.5">
        <h2 className="text-sm font-bold text-violet-100">Votre priorité</h2>
        <p className="mt-1 text-sm leading-relaxed text-white">{assessment.priority}</p>
      </div>

      {estimate && (
        <dl className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 border-b border-gray-800 pb-3 text-sm">
          <dt className="text-gray-300">Estimation des invitations</dt>
          <dd className="font-bold text-white">Jusqu’à {estimate}</dd>
        </dl>
      )}

      <div className="space-y-3">
        {showPlanningOffer && (
          <>
            <p className="text-sm leading-relaxed text-gray-300">Nous concevons un outil pour suivre votre budget et vos préparatifs. Son contenu et son tarif ne sont pas encore définis.</p>
            <button
              type="button"
              disabled={saving || savingInterest}
              onClick={() => void savePlanningInterest()}
              className={primaryActionClass}
            >
              {savingInterest ? <><LoaderCircle aria-hidden="true" className="size-4 shrink-0 animate-spin" /> Enregistrement…</> : 'Noter mon intérêt'}
            </button>
            {!savingInterest && (planningError || interestStatus === 'error') && (
              <p role="alert" className="text-sm text-amber-200">Votre choix n’a pas pu être enregistré. Réessayez.</p>
            )}
          </>
        )}

        {planningInterest === true && (
          <p role="status" className="flex items-center gap-2 text-sm text-violet-100">
            <Check className="size-4 shrink-0" aria-hidden="true" /> Merci, votre intérêt est noté.
          </p>
        )}

        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={showPlanningOffer ? `${actionClass} border border-gray-700 text-gray-100 hover:bg-gray-900` : primaryActionClass}
        >
          <WhatsAppGlyph className="size-4 shrink-0" />
          {assessment.direction === 'neutral' ? 'Échanger sur mon projet' : 'Échanger sur mon invitation'}
        </a>
      </div>

      <details className="group border-t border-gray-800">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 rounded-sm py-2 text-sm font-semibold text-violet-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 [&::-webkit-details-marker]:hidden">
          Voir le détail de mes réponses
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 transition-transform group-open:rotate-180" />
        </summary>
        <dl className="divide-y divide-gray-800 text-sm">
          {assessment.details.map(({ label, value }) => (
            <div key={label} className="grid grid-cols-2 gap-3 py-2.5">
              <dt className="text-gray-400">{label}</dt>
              <dd className="break-words text-gray-100">{value}</dd>
            </div>
          ))}
          {reference && (
            <div className="grid grid-cols-2 gap-3 py-2.5">
              <dt className="text-gray-400">Référence de votre demande</dt>
              <dd className="break-words text-gray-100">{reference}</dd>
            </div>
          )}
        </dl>
      </details>
    </section>
  );
}
