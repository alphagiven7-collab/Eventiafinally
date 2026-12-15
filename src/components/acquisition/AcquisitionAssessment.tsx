'use client';

import { useId } from 'react';
import { ChevronDown } from 'lucide-react';
import type { getAcquisitionAssessment } from '@/lib/acquisition/assessment';

export type AcquisitionAssessmentProps = {
  assessment: ReturnType<typeof getAcquisitionAssessment>;
  reference: string;
  estimate?: string;
  estimateQuantity?: number | null;
};

export default function AcquisitionAssessment({
  assessment,
  reference,
  estimate,
  estimateQuantity,
}: AcquisitionAssessmentProps) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="space-y-5">
      <div>
        <h1 id={headingId} tabIndex={-1} className="text-2xl font-extrabold text-white outline-none sm:text-3xl">Prêt(e) à commander ?</h1>
        {assessment.context.length > 0 && (
          <p className="mt-1.5 text-sm text-gray-300">{assessment.context.join(' · ')}</p>
        )}
      </div>

      <div className="rounded-xl border border-violet-400/20 bg-violet-950/50 px-4 py-3.5">
        <p className="text-sm leading-relaxed text-white">Ajoutez les informations déjà connues pour lancer la création. Vous pourrez préciser le reste avec notre équipe.</p>
      </div>

      <p className="rounded-xl border border-gray-800 bg-gray-900/70 px-4 py-3 text-sm leading-relaxed text-gray-200">
        Première création en moins de 3 heures après réception de toutes vos informations. Vous pourrez personnaliser et modifier votre invitation jusqu’au jour J.
      </p>

      {estimate && (
        <dl className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 border-b border-gray-800 pb-3 text-sm">
          <dt className="text-gray-300">Estimation des invitations</dt>
          <dd className="font-bold text-white">Jusqu’à {estimate}</dd>
          {estimateQuantity != null && (
            <dd className="w-full text-xs text-gray-400">Calculée sur {estimateQuantity} invitations</dd>
          )}
        </dl>
      )}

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
